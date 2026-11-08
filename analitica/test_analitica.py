"""Pruebas de la limpieza y del ETL completo, con datos de ejemplo (nunca con tus datos reales).

Correr: python -m unittest discover -s analitica
"""

import json
import os
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import etl  # noqa: E402
import transformar as t  # noqa: E402


class PartirFila(unittest.TestCase):
    def test_respeta_barra_escapada(self):
        fila = "| 1 | [NestJS \\| AWS](https://www.getonbrd.com/jobs/x) | WiTi | Semi Senior |"
        self.assertEqual(
            t.partir_fila(fila), ["1", "[NestJS | AWS](https://www.getonbrd.com/jobs/x)", "WiTi", "Semi Senior"]
        )

    def test_descarta_filas_con_columnas_de_mas(self):
        texto = "| # | Oferta | Empresa |\n| --- | --- | --- |\n| 1 | a | b |\n| 2 | a | b | sobra |\n"
        self.assertEqual(len(t.leer_tabla_reporte(texto)), 1)


class Salario(unittest.TestCase):
    def test_rango_mensual(self):
        s = t.parsear_salario("4500–5000 USD/mes")
        self.assertEqual((s["salario_min"], s["salario_max"], s["moneda"], s["periodo"]), (4500, 5000, "USD", "mes"))
        self.assertEqual(s["salario_mensual_usd"], 4750)

    def test_miles_con_k_en_ingles(self):
        s = t.parsear_salario("$3.5k–$5k/month")
        self.assertEqual((s["salario_min"], s["salario_max"], s["periodo"]), (3500, 5000, "mes"))

    def test_por_tarea_no_es_mensual(self):
        s = t.parsear_salario("$1000 per task")
        self.assertEqual(s["periodo"], "tarea")
        self.assertIsNone(s["salario_mensual_usd"])

    def test_anual_se_divide_en_12(self):
        self.assertEqual(t.parsear_salario("60000 USD/año")["salario_mensual_usd"], 5000)

    def test_cop_no_se_convierte(self):
        s = t.parsear_salario("4.000.000 COP/mes")
        self.assertEqual(s["moneda"], "COP")
        self.assertIsNone(s["salario_mensual_usd"])

    def test_vacio(self):
        self.assertIsNone(t.parsear_salario("—")["salario_min"])


class Identidad(unittest.TestCase):
    def test_ids_iguales_a_la_memoria(self):
        self.assertEqual(t.id_desde_url("https://www.getonbrd.com/jobs/dev-front-acme-bogota"), "dev-front-acme-bogota")
        self.assertEqual(
            t.id_desde_url("https://remotive.com/remote-jobs/software-development/full-stack-developer-2091165"),
            "remotive-2091165",
        )
        self.assertEqual(
            t.id_desde_url("https://job-boards.greenhouse.io/backblaze/jobs/5450499008"),
            "greenhouse-backblaze-5450499008",
        )

    def test_empresa(self):
        self.assertEqual(t.normalizar_empresa("Backblaze External Website"), "Backblaze")
        self.assertEqual(t.normalizar_empresa("Fluence International, Inc."), "Fluence International")
        self.assertEqual(t.normalizar_empresa("Agilesoft SpA"), "Agilesoft")
        self.assertEqual(t.normalizar_empresa("  Sezzle  "), "Sezzle")


class Ubicacion(unittest.TestCase):
    def test_modalidad_y_colombia(self):
        self.assertEqual(t.modalidad("Remoto, cualquier país"), "Remoto")
        self.assertEqual(t.acepta_colombia("Remoto, cualquier país"), "Sí")
        self.assertEqual(t.acepta_colombia("Remoto local: verifica si acepta Colombia"), "Por verificar")
        self.assertEqual(t.modalidad("Híbrido en Bogota D.C. / DC / Colombia"), "Híbrido")
        self.assertEqual(t.acepta_colombia("Híbrido en Bogota D.C. / DC / Colombia"), "Sí")


class Palabras(unittest.TestCase):
    def test_variantes_se_unen(self):
        self.assertEqual(t.normalizar_palabra("PowerBI"), "Power BI")
        self.assertEqual(t.normalizar_palabra("power bi"), "Power BI")
        self.assertEqual(t.normalizar_palabra("Node.js"), "Node.js")
        self.assertEqual(t.normalizar_palabra("NodeJS"), "Node.js")
        self.assertEqual(t.normalizar_palabra("Coralogix"), "Coralogix")

    def test_estado_con_guion_bajo(self):
        self.assertEqual(t.normalizar_estado("no_cumple"), "no cumple")
        self.assertEqual(t.normalizar_estado("Parcial"), "parcial")
        self.assertEqual(t.normalizar_estado(None), "no cumple")

    def test_porcentaje(self):
        self.assertEqual(t.parsear_porcentaje("75 %"), 75)
        self.assertEqual(t.parsear_porcentaje("(guardado) 59 %"), 59)
        self.assertIsNone(t.parsear_porcentaje("sin analizar"))


REPORTE_VIEJO = """# Búsqueda de ofertas — 2026-10-16

| # | Oferta | Empresa | Nivel | Ubicación | Salario | Encaje (IA) | Coincidencia de stack |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | [Dev Front](https://www.getonbrd.com/jobs/dev-front-acme) | Acme SpA | Junior | Remoto, cualquier país | 2500–3000 USD/mes | sin analizar | 80 |
"""

REPORTE_NUEVO = """# Búsqueda de ofertas — 2026-11-04

| # | Oferta | Empresa | Nivel | Ubicación | Salario | Pago | Inglés | Encaje (IA) | Coincidencia de stack |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | [Dev Front](https://www.getonbrd.com/jobs/dev-front-acme) | Acme SpA | Junior | Remoto, cualquier país | 2500–3000 USD/mes | USD | lo piden | sin analizar | 85 |
| 2 | 🆕 [SRE \\| LATAM](https://job-boards.greenhouse.io/backblaze/jobs/111) | Backblaze External Website | No indica | Remoto desde Colombia | — | no dice | oferta en inglés | sin analizar | 70 |

## Detalle de las analizadas
"""


class EtlCompleto(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        base = Path(self.tmp.name)
        self.base = base
        (base / "salidas").mkdir()
        (base / "memoria").mkdir()
        (base / "salidas" / "busqueda-2026-10-16.md").write_text(REPORTE_VIEJO, encoding="utf-8")
        (base / "salidas" / "busqueda-2026-11-04-0149.md").write_text(REPORTE_NUEVO, encoding="utf-8")
        (base / "salidas" / "analisis-manual.json").write_text(
            json.dumps(
                {
                    "cargo": "Analista",
                    "empresa": "Aspen",
                    "encaje": 19,
                    "requisitos": [{"requisito": "Python", "tipo": "obligatorio", "estado": "cumple"}],
                    "palabras_clave_faltantes": ["PowerBI", "Power BI", "Excel"],
                }
            ),
            encoding="utf-8",
        )
        memoria = {
            "ofertas": {"dev-front-acme": {"titulo": "Dev Front", "empresa": "Acme SpA", "estado": "postulada"}},
            "cache": {
                "dev-front-acme|a|b|modelo": {
                    "ofertaId": "dev-front-acme",
                    "guardadoEl": "2026-11-04T10:00:00.000Z",
                    "resultado": {
                        "cargo": "Dev Front",
                        "empresa": "Acme",
                        "encaje": 70,
                        "requisitos": [
                            {"requisito": "React", "tipo": "obligatorio", "estado": "cumple"},
                            {"requisito": "AWS", "tipo": "deseable", "estado": "no cumple"},
                        ],
                        "palabras_clave_faltantes": ["AWS"],
                    },
                }
            },
        }
        (base / "memoria" / "memoria.json").write_text(json.dumps(memoria), encoding="utf-8")
        (base / "memoria" / "gasto.json").write_text(
            json.dumps({"dias": {"2026-11-04": {"usd": 0.3, "analisis": 3}}}), encoding="utf-8"
        )
        self.conteos = etl.ejecutar("production", base)
        self.db = sqlite3.connect(base / "salidas" / "analitica" / "analitica.db")

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def uno(self, sql):
        return self.db.execute(sql).fetchone()

    def test_oferta_repetida_queda_una_sola_vez_con_su_historial(self):
        self.assertEqual(self.uno("select count(*) from ofertas where oferta_id='dev-front-acme'")[0], 1)
        fila = self.uno(
            "select veces_vista, primera_vez, ultima_vez, coincidencia_stack, pago, empresa, estado_memoria, encaje "
            "from ofertas where oferta_id='dev-front-acme'"
        )
        self.assertEqual(fila, (2, "2026-10-16", "2026-11-04", 85, "USD", "Acme", "postulada", 70))

    def test_titulo_con_barra_y_empresa_limpia(self):
        fila = self.uno("select titulo, empresa, fuente from ofertas where oferta_id='greenhouse-backblaze-111'")
        self.assertEqual(fila, ("SRE | LATAM", "Backblaze", "Greenhouse"))

    def test_analisis_manual_y_palabras_sin_duplicar(self):
        self.assertEqual(self.conteos["analisis"], 2)
        palabras = {p for (p,) in self.db.execute("select palabra from palabras_faltantes where analisis_id like 'manual-%'")}
        self.assertEqual(palabras, {"Power BI", "Excel"})

    def test_requisitos_con_peso(self):
        self.assertEqual(self.uno("select sum(peso) from requisitos")[0], 2 + 1 + 2)

    def test_gasto(self):
        self.assertEqual(self.uno("select usd_por_analisis from gasto_diario")[0], 0.1)

    def test_csv_con_bom_para_excel(self):
        crudo = (self.base / "salidas" / "analitica" / "ofertas.csv").read_bytes()
        self.assertTrue(crudo.startswith(b"\xef\xbb\xbf"))

    def test_consultas_sql_corren(self):
        sql = (Path(__file__).resolve().parent / "consultas.sql").read_text(encoding="utf-8")
        consultas = [c for c in sql.split(";") if "select" in c.lower()]
        self.assertEqual(len(consultas), 9)
        for consulta in consultas:
            self.db.execute(consulta).fetchall()  # falla si alguna tiene un error de SQL


class Entornos(unittest.TestCase):
    def test_produccion_usa_las_rutas_de_siempre(self):
        r = etl.rutas("production", Path("/p"))
        self.assertEqual(r["memoria"], Path("/p/memoria/memoria.json"))
        self.assertEqual(r["destino"], Path("/p/salidas/analitica"))

    def test_desarrollo_vive_en_datos(self):
        self.assertEqual(etl.rutas("development", Path("/p"))["salidas"], Path("/p/datos/development/salidas"))


if __name__ == "__main__":
    os.environ.setdefault("PYTHONIOENCODING", "utf-8")
    unittest.main()
