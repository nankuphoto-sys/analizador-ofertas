"""ETL del Analizador de ofertas: extrae, limpia y carga los datos para analizarlos en Power BI, Excel o SQL.

Extrae de:
  - memoria/memoria.json  (ofertas vistas, su estado y los análisis guardados)
  - memoria/gasto.json    (gasto de API por día)
  - salidas/busqueda-*.md (cada búsqueda: qué ofertas trajo, con salario, nivel, ubicación...)
  - salidas/*.json        (análisis corridos a mano con `npm run analizar`)

Carga en <salidas>/analitica/:
  - un CSV por tabla (UTF-8 con BOM, para que Excel muestre bien las tildes)
  - analitica.db (SQLite) con las mismas tablas, para consultarlas con SQL

Uso:
  python analitica/etl.py                 # entorno de desarrollo (datos/development/)
  APP_ENV=production python analitica/etl.py   # tus datos reales (memoria/ y salidas/)
  python analitica/etl.py --base <carpeta>     # otra carpeta raíz (las pruebas la usan)
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import sqlite3
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import transformar as t  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent

# Mismo criterio que src/entorno.ts: producción usa memoria/ y salidas/; el resto vive en datos/<entorno>/.
_ENTORNOS = {"production", "development", "test"}


def rutas(entorno: str, base: Path) -> dict[str, Path]:
    prefijo = base if entorno == "production" else base / "datos" / entorno
    return {
        "memoria": prefijo / "memoria" / "memoria.json",
        "gasto": prefijo / "memoria" / "gasto.json",
        "salidas": prefijo / "salidas",
        "destino": prefijo / "salidas" / "analitica",
    }


def leer_json(ruta: Path) -> dict:
    if not ruta.exists():
        return {}
    return json.loads(ruta.read_text(encoding="utf-8"))


# ---------- Extracción + transformación ----------


def extraer_busquedas(carpeta: Path) -> tuple[list[dict], list[dict], dict[str, dict]]:
    """Lee todos los reportes. Devuelve (búsquedas, apariciones, última ficha vista de cada oferta)."""
    busquedas: list[dict] = []
    apariciones: list[dict] = []
    fichas: dict[str, dict] = {}

    reportes = []
    for ruta in carpeta.glob("busqueda-*.md"):
        info = t.info_reporte(ruta.name)
        if info["fecha"]:
            reportes.append((info["fecha"], info["hora"] or "00:00", ruta, info))
    reportes.sort(key=lambda r: (r[0], r[1], r[2].name))  # orden cronológico: la última ficha gana

    for fecha, _hora, ruta, info in reportes:
        busqueda_id = ruta.stem
        filas = t.leer_tabla_reporte(ruta.read_text(encoding="utf-8"))
        vistas_en_esta = set()
        for fila in filas:
            titulo, url, es_nueva = t.separar_enlace(fila.get("Oferta", ""))
            oferta_id = t.id_desde_url(url)
            if not oferta_id or oferta_id in vistas_en_esta:
                continue  # sin enlace reconocible, o repetida dentro del mismo reporte
            vistas_en_esta.add(oferta_id)
            coincidencia = t.parsear_porcentaje(fila.get("Coincidencia de stack"))
            encaje = t.parsear_porcentaje(fila.get("Encaje (IA)"))
            apariciones.append(
                {
                    "busqueda_id": busqueda_id,
                    "fecha": fecha,
                    "oferta_id": oferta_id,
                    "posicion": int(fila["#"]) if fila.get("#", "").isdigit() else None,
                    "es_nueva": int(es_nueva),
                    "coincidencia_stack": coincidencia,
                    "encaje_reporte": encaje,
                }
            )
            salario = t.parsear_salario(fila.get("Salario"))
            ficha = fichas.setdefault(oferta_id, {"primera_vez": fecha, "veces_vista": 0})
            ficha["veces_vista"] += 1
            ficha.update(
                {
                    "oferta_id": oferta_id,
                    "titulo": titulo,
                    "empresa_original": fila.get("Empresa"),
                    "empresa": t.normalizar_empresa(fila.get("Empresa")),
                    "fuente": t.fuente_desde_url(url),
                    "url": url,
                    "nivel": t.normalizar_nivel(fila.get("Nivel")),
                    "ubicacion": t.vacio_a_none(fila.get("Ubicación")),
                    "modalidad": t.modalidad(fila.get("Ubicación")),
                    "acepta_colombia": t.acepta_colombia(fila.get("Ubicación")),
                    "salario_texto": t.vacio_a_none(fila.get("Salario")),
                    **salario,
                    # Pago e Inglés no existen en los reportes más viejos: no se pisa un dato con vacío.
                    "pago": t.vacio_a_none(fila.get("Pago")) or ficha.get("pago"),
                    "ingles": t.vacio_a_none(fila.get("Inglés")) or ficha.get("ingles"),
                    "coincidencia_stack": coincidencia,
                    "ultima_vez": fecha,
                }
            )
            if encaje is not None:
                ficha["encaje_reporte"] = encaje

        busquedas.append(
            {
                "busqueda_id": busqueda_id,
                "archivo": ruta.name,
                "fecha": fecha,
                "hora": info["hora"],
                "etiqueta": info["etiqueta"],
                "n_ofertas": len(vistas_en_esta),
            }
        )
    return busquedas, apariciones, fichas


def extraer_analisis(memoria: dict, carpeta_salidas: Path) -> tuple[list[dict], list[dict], list[dict]]:
    """Análisis guardados en la memoria + los corridos a mano. Devuelve (análisis, requisitos, palabras)."""
    analisis: list[dict] = []
    requisitos: list[dict] = []
    palabras: list[dict] = []

    fuentes_analisis = []
    for entrada in (memoria.get("cache") or {}).values():
        fuentes_analisis.append(
            (entrada.get("ofertaId"), "búsqueda", t.solo_fecha(entrada.get("guardadoEl")), entrada.get("resultado") or {})
        )
    for ruta in sorted(carpeta_salidas.glob("*.json")):
        try:
            resultado = json.loads(ruta.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            continue
        if "requisitos" not in resultado:
            continue
        fecha = date.fromtimestamp(ruta.stat().st_mtime).isoformat()
        fuentes_analisis.append((f"manual-{ruta.stem}", "manual", fecha, resultado))

    usados: dict[str, int] = {}
    for oferta_id, origen, fecha, res in fuentes_analisis:
        if not oferta_id:
            continue
        base_id = f"{oferta_id}@{fecha}"
        usados[base_id] = usados.get(base_id, 0) + 1
        analisis_id = base_id if usados[base_id] == 1 else f"{base_id}#{usados[base_id]}"
        reqs = res.get("requisitos") or []
        analisis.append(
            {
                "analisis_id": analisis_id,
                "oferta_id": oferta_id,
                "origen": origen,
                "fecha": fecha,
                "cargo": res.get("cargo"),
                "empresa": t.normalizar_empresa(res.get("empresa")),
                "encaje": res.get("encaje"),
                **t.resumir_requisitos(reqs),
                "n_evidencias_rechazadas": len(res.get("evidencias_rechazadas") or []),
                "n_advertencias": len(res.get("advertencias") or []),
            }
        )
        for n, r in enumerate(reqs, start=1):
            estado = t.normalizar_estado(r.get("estado"))
            requisitos.append(
                {
                    "analisis_id": analisis_id,
                    "n": n,
                    "requisito": (r.get("requisito") or "").strip(),
                    "tipo": r.get("tipo"),
                    "estado": estado,
                    "puntos": t.PUNTOS_ESTADO.get(estado, 0.0),
                    "peso": 2 if r.get("tipo") == "obligatorio" else 1,
                }
            )
        vistas = set()
        for original in res.get("palabras_clave_faltantes") or []:
            palabra = t.normalizar_palabra(original)
            if palabra and palabra not in vistas:
                vistas.add(palabra)
                palabras.append({"analisis_id": analisis_id, "palabra": palabra, "palabra_original": original})
    return analisis, requisitos, palabras


def armar_ofertas(fichas: dict[str, dict], memoria: dict, analisis: list[dict]) -> list[dict]:
    """Una fila por oferta: la ficha más reciente de los reportes + estado en memoria + último encaje."""
    columnas = [
        "oferta_id", "titulo", "empresa", "empresa_original", "fuente", "url", "nivel", "modalidad",
        "acepta_colombia", "ubicacion", "salario_texto", "salario_min", "salario_max", "moneda", "periodo",
        "salario_mensual_usd", "pago", "ingles", "coincidencia_stack", "primera_vez", "ultima_vez",
        "veces_vista", "estado_memoria", "encaje",
    ]
    ofertas = {k: dict(v) for k, v in fichas.items()}

    for oferta_id, m in (memoria.get("ofertas") or {}).items():
        fila = ofertas.setdefault(
            oferta_id,
            {
                "oferta_id": oferta_id,
                "titulo": m.get("titulo"),
                "empresa_original": m.get("empresa"),
                "empresa": t.normalizar_empresa(m.get("empresa")),
                "fuente": t.fuente_desde_id(oferta_id),
                "primera_vez": t.solo_fecha(m.get("vistaPorPrimeraVez")),
                "veces_vista": 0,
            },
        )
        fila["estado_memoria"] = m.get("estado")

    ultimo_encaje: dict[str, tuple[str, int]] = {}
    for a in analisis:
        previo = ultimo_encaje.get(a["oferta_id"])
        if a["encaje"] is not None and (previo is None or (a["fecha"] or "") >= previo[0]):
            ultimo_encaje[a["oferta_id"]] = (a["fecha"] or "", a["encaje"])
        ofertas.setdefault(
            a["oferta_id"],
            {
                "oferta_id": a["oferta_id"],
                "titulo": a["cargo"],
                "empresa": a["empresa"],
                "empresa_original": a["empresa"],
                "fuente": t.fuente_desde_id(a["oferta_id"]),
                "primera_vez": a["fecha"],
                "veces_vista": 0,
            },
        )

    salida = []
    for oferta_id, fila in sorted(ofertas.items()):
        if oferta_id in ultimo_encaje:
            fila["encaje"] = ultimo_encaje[oferta_id][1]
        else:
            fila["encaje"] = fila.get("encaje_reporte")
        # Ofertas que solo están en la memoria o en un análisis manual: no hay ficha del reporte.
        for campo in ("nivel", "modalidad", "acepta_colombia"):
            fila[campo] = fila.get(campo) or "No indica"
        salida.append({c: fila.get(c) for c in columnas})
    return salida


def extraer_gasto(gasto: dict) -> list[dict]:
    filas = []
    for dia, valores in sorted((gasto.get("dias") or {}).items()):
        usd = round(float(valores.get("usd") or 0), 4)
        n = int(valores.get("analisis") or 0)
        filas.append({"fecha": dia, "usd": usd, "analisis": n, "usd_por_analisis": round(usd / n, 4) if n else None})
    return filas


# ---------- Carga ----------

TIPOS_SQL = {
    "posicion": "INTEGER", "es_nueva": "INTEGER", "coincidencia_stack": "INTEGER", "encaje_reporte": "INTEGER",
    "n_ofertas": "INTEGER", "encaje": "INTEGER", "veces_vista": "INTEGER", "n": "INTEGER", "peso": "INTEGER",
    "n_requisitos": "INTEGER", "n_obligatorios": "INTEGER", "n_cumple": "INTEGER", "n_parcial": "INTEGER",
    "n_no_cumple": "INTEGER", "n_evidencias_rechazadas": "INTEGER", "n_advertencias": "INTEGER", "analisis": "INTEGER",
    "salario_min": "REAL", "salario_max": "REAL", "salario_mensual_usd": "REAL", "usd": "REAL",
    "usd_por_analisis": "REAL", "puntos": "REAL",
}
CLAVES = {"ofertas": "oferta_id", "busquedas": "busqueda_id", "analisis": "analisis_id", "gasto_diario": "fecha"}


def escribir_csv(ruta: Path, filas: list[dict], columnas: list[str]) -> None:
    with ruta.open("w", encoding="utf-8-sig", newline="") as f:
        escritor = csv.DictWriter(f, fieldnames=columnas)
        escritor.writeheader()
        escritor.writerows(filas)


def cargar(destino: Path, tablas: dict[str, tuple[list[str], list[dict]]]) -> Path:
    destino.mkdir(parents=True, exist_ok=True)
    ruta_db = destino / "analitica.db"
    if ruta_db.exists():
        ruta_db.unlink()  # se reconstruye completa en cada corrida: la fuente de verdad son los JSON y reportes
    con = sqlite3.connect(ruta_db)
    try:
        for nombre, (columnas, filas) in tablas.items():
            escribir_csv(destino / f"{nombre}.csv", filas, columnas)
            defs = []
            for c in columnas:
                d = f'"{c}" {TIPOS_SQL.get(c, "TEXT")}'
                if CLAVES.get(nombre) == c:
                    d += " PRIMARY KEY"
                defs.append(d)
            con.execute(f'CREATE TABLE "{nombre}" ({", ".join(defs)})')
            marcas = ", ".join("?" for _ in columnas)
            con.executemany(
                f'INSERT INTO "{nombre}" VALUES ({marcas})', [tuple(f.get(c) for c in columnas) for f in filas]
            )
        con.commit()
    finally:
        con.close()
    return ruta_db


def columnas_de(filas: list[dict], respaldo: list[str]) -> list[str]:
    return list(filas[0].keys()) if filas else respaldo


def ejecutar(entorno: str, base: Path) -> dict[str, int]:
    r = rutas(entorno, base)
    memoria = leer_json(r["memoria"])
    gasto = leer_json(r["gasto"])
    busquedas, apariciones, fichas = extraer_busquedas(r["salidas"]) if r["salidas"].exists() else ([], [], {})
    analisis, requisitos, palabras = extraer_analisis(memoria, r["salidas"]) if r["salidas"].exists() else ([], [], [])
    ofertas = armar_ofertas(fichas, memoria, analisis)
    gasto_diario = extraer_gasto(gasto)

    tablas = {
        "ofertas": (columnas_de(ofertas, ["oferta_id"]), ofertas),
        "busquedas": (["busqueda_id", "archivo", "fecha", "hora", "etiqueta", "n_ofertas"], busquedas),
        "apariciones": (
            ["busqueda_id", "fecha", "oferta_id", "posicion", "es_nueva", "coincidencia_stack", "encaje_reporte"],
            apariciones,
        ),
        "analisis": (columnas_de(analisis, ["analisis_id", "oferta_id"]), analisis),
        "requisitos": (["analisis_id", "n", "requisito", "tipo", "estado", "puntos", "peso"], requisitos),
        "palabras_faltantes": (["analisis_id", "palabra", "palabra_original"], palabras),
        "gasto_diario": (["fecha", "usd", "analisis", "usd_por_analisis"], gasto_diario),
    }
    cargar(r["destino"], tablas)
    return {nombre: len(filas) for nombre, (_c, filas) in tablas.items()}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--base", type=Path, default=RAIZ, help="carpeta raíz del proyecto")
    args = parser.parse_args()
    entorno = os.environ.get("APP_ENV", "development")
    if entorno not in _ENTORNOS:
        sys.exit(f"APP_ENV desconocido: {entorno}")
    conteos = ejecutar(entorno, args.base)
    destino = rutas(entorno, args.base)["destino"]
    print(f"Entorno: {entorno}")
    for nombre, n in conteos.items():
        print(f"  {nombre:<20} {n:>5} filas")
    print(f"Listo: {destino}")


if __name__ == "__main__":
    main()
