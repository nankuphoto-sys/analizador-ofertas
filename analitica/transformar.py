"""Limpieza y transformación de los datos del Analizador de ofertas.

Funciones puras: reciben texto o diccionarios y devuelven valores limpios.
No leen archivos (eso lo hace etl.py), así se pueden probar con datos de ejemplo.
"""

from __future__ import annotations

import re
import unicodedata
from datetime import datetime
from urllib.parse import urlparse

# ---------- Reportes de búsqueda (Markdown) ----------

# Un "|" escapado (\|) es parte del texto, por ejemplo "NestJS \| Cloud Native".
# Si se parte la fila por cualquier "|", las columnas quedan corridas.
_SEPARADOR_COLUMNA = re.compile(r"(?<!\\)\|")
_ENLACE_MD = re.compile(r"\[(?P<texto>.*?)\]\((?P<url>[^)\s]+)\)")
_NOMBRE_REPORTE = re.compile(r"busqueda-(\d{4}-\d{2}-\d{2})(?:-(\d{4}))?(?:-(.+))?\.md$")


def partir_fila(linea: str) -> list[str]:
    """Parte una fila de tabla Markdown en celdas, respetando los '\\|' escapados."""
    linea = linea.strip()
    if linea.startswith("|"):
        linea = linea[1:]
    if linea.endswith("|") and not linea.endswith("\\|"):
        linea = linea[:-1]
    return [c.strip().replace("\\|", "|") for c in _SEPARADOR_COLUMNA.split(linea)]


def leer_tabla_reporte(texto: str) -> list[dict[str, str]]:
    """Devuelve las filas de la tabla principal de un reporte, como {columna: valor}.

    Funciona con los dos formatos que ha tenido el reporte (con y sin las columnas Pago e Inglés).
    """
    encabezado: list[str] | None = None
    filas: list[dict[str, str]] = []
    for linea in texto.splitlines():
        if linea.startswith("| # |"):
            encabezado = partir_fila(linea)
            continue
        if encabezado and re.match(r"^\| \d+ \|", linea):
            celdas = partir_fila(linea)
            if len(celdas) != len(encabezado):
                # Fila rota: se descarta en vez de guardar columnas corridas.
                continue
            filas.append(dict(zip(encabezado, celdas)))
        elif encabezado and filas and not linea.startswith("|"):
            break  # terminó la tabla
    return filas


def info_reporte(nombre_archivo: str) -> dict[str, str | None]:
    """Saca fecha, hora y etiqueta del nombre del reporte (busqueda-2026-11-04-0149.md)."""
    m = _NOMBRE_REPORTE.search(nombre_archivo)
    if not m:
        return {"fecha": None, "hora": None, "etiqueta": None}
    fecha, hora, etiqueta = m.groups()
    return {
        "fecha": fecha,
        "hora": f"{hora[:2]}:{hora[2:]}" if hora else None,
        "etiqueta": etiqueta,
    }


def separar_enlace(celda: str) -> tuple[str, str | None, bool]:
    """'🆕 [Título](url)' -> ('Título', 'url', es_nueva)."""
    es_nueva = "🆕" in celda
    m = _ENLACE_MD.search(celda)
    if not m:
        return celda.replace("🆕", "").strip(), None, es_nueva
    return m.group("texto").strip(), m.group("url"), es_nueva


# ---------- Identidad de la oferta y fuente ----------


def fuente_desde_url(url: str | None) -> str:
    if not url:
        return "Desconocida"
    host = urlparse(url).netloc.lower()
    if "getonbrd" in host:
        return "Get on Board"
    if "remotive" in host:
        return "Remotive"
    if "greenhouse" in host:
        return "Greenhouse"
    return host or "Desconocida"


def id_desde_url(url: str | None) -> str | None:
    """Arma el mismo id que usa la memoria del analizador para cada fuente."""
    if not url:
        return None
    ruta = urlparse(url).path.rstrip("/")
    fuente = fuente_desde_url(url)
    if fuente == "Get on Board":
        return ruta.split("/")[-1]
    if fuente == "Remotive":
        m = re.search(r"-(\d+)$", ruta)
        return f"remotive-{m.group(1)}" if m else None
    if fuente == "Greenhouse":
        m = re.search(r"/([^/]+)/jobs/(\d+)", ruta)
        return f"greenhouse-{m.group(1)}-{m.group(2)}" if m else None
    return None


def fuente_desde_id(oferta_id: str) -> str:
    if oferta_id.startswith("remotive-"):
        return "Remotive"
    if oferta_id.startswith("greenhouse-"):
        return "Greenhouse"
    if oferta_id.startswith("manual-"):
        return "Manual"
    return "Get on Board"


_SUFIJOS_EMPRESA = re.compile(
    r"(,?\s+(inc\.?|llc|ltd\.?|s\.?a\.?s\.?|s\.?a\.?|spa|corp\.?)|\s+external website)\s*$",
    re.IGNORECASE,
)


def normalizar_empresa(nombre: str | None) -> str | None:
    """Quita sufijos legales y ruido ('Backblaze External Website' -> 'Backblaze')."""
    if not nombre:
        return None
    limpio = re.sub(r"\s+", " ", nombre).strip()
    anterior = None
    while anterior != limpio:  # puede haber más de un sufijo: 'X, Inc. External Website'
        anterior = limpio
        limpio = _SUFIJOS_EMPRESA.sub("", limpio).strip(" ,")
    return limpio or None


# ---------- Ubicación, nivel, inglés ----------


def modalidad(ubicacion: str | None) -> str:
    if not ubicacion:
        return "No indica"
    texto = ubicacion.lower()
    if texto.startswith("remoto"):
        return "Remoto"
    if texto.startswith("híbrido") or texto.startswith("hibrido"):
        return "Híbrido"
    if texto.startswith("presencial"):
        return "Presencial"
    return "No indica"


def acepta_colombia(ubicacion: str | None) -> str:
    """'Sí', 'Por verificar' o 'No indica', según lo que dice la columna Ubicación."""
    if not ubicacion:
        return "No indica"
    texto = sin_tildes(ubicacion.lower())
    if "verifica" in texto:
        return "Por verificar"
    if "cualquier pais" in texto or "colombia" in texto:
        return "Sí"
    return "No indica"


def normalizar_nivel(nivel: str | None) -> str:
    if not nivel or nivel.strip() in {"", "—", "-"}:
        return "No indica"
    return nivel.strip()


def vacio_a_none(valor: str | None) -> str | None:
    if valor is None:
        return None
    valor = valor.strip()
    return None if valor in {"", "—", "-"} else valor


# ---------- Salario ----------

_NUMERO = re.compile(r"(\d+(?:[.,]\d+)?)\s*(k)?", re.IGNORECASE)


def _a_numero(texto: str, tiene_k: bool) -> float:
    valor = float(texto.replace(",", "."))
    return valor * 1000 if tiene_k else valor


def parsear_salario(texto: str | None) -> dict[str, object]:
    """Convierte el salario escrito libremente en columnas.

    '4500–5000 USD/mes' -> min 4500, max 5000, USD, mes
    '$3.5k–$5k/month'   -> min 3500, max 5000, USD, mes
    '$1000 per task'    -> min 1000, max 1000, USD, tarea
    '—'                 -> todo vacío
    """
    vacio = {
        "salario_min": None,
        "salario_max": None,
        "moneda": None,
        "periodo": None,
        "salario_mensual_usd": None,
    }
    if not texto or vacio_a_none(texto) is None:
        return vacio
    t = texto.lower()
    numeros = [_a_numero(n, bool(k)) for n, k in _NUMERO.findall(t)]
    if not numeros:
        return vacio

    if "cop" in t:
        moneda = "COP"
    elif "clp" in t:
        moneda = "CLP"
    elif "eur" in t or "€" in t:
        moneda = "EUR"
    elif "usd" in t or "$" in t:
        moneda = "USD"
    else:
        moneda = None

    if "task" in t or "tarea" in t:
        periodo = "tarea"
    elif "hour" in t or "hora" in t or "/h" in t:
        periodo = "hora"
    elif "year" in t or "año" in t or "anual" in t:
        periodo = "año"
    elif "month" in t or "mes" in t:
        periodo = "mes"
    else:
        periodo = None

    minimo, maximo = min(numeros[:2]), max(numeros[:2])
    mensual = None
    if moneda == "USD" and periodo in {"mes", "año"}:
        medio = (minimo + maximo) / 2
        mensual = round(medio / 12 if periodo == "año" else medio, 2)
    return {
        "salario_min": minimo,
        "salario_max": maximo,
        "moneda": moneda,
        "periodo": periodo,
        "salario_mensual_usd": mensual,
    }


# ---------- Encaje y coincidencia ----------


def parsear_porcentaje(texto: str | None) -> int | None:
    """'75 %', '(guardado) 75 %' -> 75; 'sin analizar' -> None."""
    if not texto:
        return None
    m = re.search(r"(\d{1,3})\s*%?", texto)
    if not m or "sin analizar" in texto.lower():
        return None
    valor = int(m.group(1))
    return valor if 0 <= valor <= 100 else None


# ---------- Análisis y palabras clave ----------

PUNTOS_ESTADO = {"cumple": 1.0, "parcial": 0.5, "no cumple": 0.0}

# Variantes que el modelo escribe distinto para la misma herramienta.
_ALIAS_PALABRAS = {
    "powerbi": "Power BI",
    "nodejs": "Node.js",
    "node": "Node.js",
    "reactjs": "React",
    "nextjs": "Next.js",
    "postgres": "PostgreSQL",
    "postgresql": "PostgreSQL",
    "aws": "AWS",
    "k8s": "Kubernetes",
    "excel": "Excel",
    "excelavanzado": "Excel",
    "sql": "SQL",
    "etl": "ETL",
}


def sin_tildes(texto: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", texto) if unicodedata.category(c) != "Mn")


def clave_palabra(palabra: str) -> str:
    return re.sub(r"[\s.\-_/]", "", sin_tildes(palabra.lower()))


def normalizar_palabra(palabra: str) -> str | None:
    """Une variantes ('PowerBI', 'Power BI', 'power-bi') en un solo nombre."""
    limpia = re.sub(r"\s+", " ", palabra).strip(" .,;")
    if not limpia:
        return None
    return _ALIAS_PALABRAS.get(clave_palabra(limpia), limpia)


def normalizar_estado(estado: str | None) -> str:
    """El analizador guarda 'no_cumple'; para leer en un tablero queda 'no cumple'."""
    limpio = (estado or "").strip().lower().replace("_", " ")
    return limpio if limpio in PUNTOS_ESTADO else "no cumple"


def resumir_requisitos(requisitos: list[dict]) -> dict[str, int]:
    resumen = {"n_requisitos": 0, "n_obligatorios": 0, "n_cumple": 0, "n_parcial": 0, "n_no_cumple": 0}
    for r in requisitos:
        resumen["n_requisitos"] += 1
        if r.get("tipo") == "obligatorio":
            resumen["n_obligatorios"] += 1
        estado = normalizar_estado(r.get("estado"))
        if estado == "cumple":
            resumen["n_cumple"] += 1
        elif estado == "parcial":
            resumen["n_parcial"] += 1
        else:
            resumen["n_no_cumple"] += 1
    return resumen


# ---------- Fechas ----------


def solo_fecha(iso: str | None) -> str | None:
    """'2026-11-04T06:23:20.486Z' -> '2026-11-04'."""
    if not iso:
        return None
    try:
        return datetime.fromisoformat(iso.replace("Z", "+00:00")).date().isoformat()
    except ValueError:
        return None
