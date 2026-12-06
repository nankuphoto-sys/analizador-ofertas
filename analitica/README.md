# Analítica de la búsqueda de empleo

ETL en Python (solo biblioteca estándar) que toma lo que el analizador va guardando y lo deja listo para analizarlo en **Power BI**, **Excel** o **SQL**. Responde preguntas como: qué fuente trae mejores ofertas, qué habilidades faltan más seguido, cuánto pagan y cuánto cuesta cada análisis.

```
memoria/memoria.json ─┐
memoria/gasto.json ───┤   extraer → limpiar → cargar
salidas/busqueda-*.md ┼──────────────────────────────▶ salidas/analitica/*.csv + analitica.db
salidas/*.json ───────┘
```

## Correr

```bash
npm run analitica:prod     # con tus datos reales (memoria/ y salidas/)
npm run analitica          # entorno de desarrollo (datos/development/)
npm run test:analitica     # pruebas, con datos de ejemplo
```

La salida queda en `salidas/analitica/`, que git ignora: sale de tu búsqueda personal.

## Qué limpia

| Problema en los datos de origen | Ejemplo | Cómo queda |
| --- | --- | --- |
| La misma oferta aparece en varias búsquedas | Liferay LATAM sale en 9 reportes | Una fila en `ofertas`, con `primera_vez`, `ultima_vez` y `veces_vista`; el detalle queda en `apariciones` |
| Salario en texto libre | `$3.5k–$5k/month`, `4500–5000 USD/mes`, `$1000 per task` | `salario_min`, `salario_max`, `moneda`, `periodo` y `salario_mensual_usd` (solo si es USD por mes o por año; por tarea no se convierte) |
| `\|` escapado dentro del título | `NestJS \| Cloud Native \| AWS` | Se respeta al partir la tabla, así las columnas no se corren |
| Formato del reporte cambió | Los reportes viejos no tienen Pago ni Inglés | Se leen ambos formatos y un dato viejo vacío no pisa uno nuevo |
| Nombres de empresa con ruido | `Backblaze External Website`, `Agilesoft SpA` | `Backblaze`, `Agilesoft` (el original queda en `empresa_original`) |
| Variantes de la misma herramienta | `PowerBI`, `Power BI`, `NodeJS` | `Power BI`, `Node.js` |
| Estado con guion bajo | `no_cumple` | `no cumple` |
| Ubicación en texto libre | `Remoto local: verifica si acepta Colombia` | `modalidad` = Remoto, `acepta_colombia` = Por verificar |

## Modelo de datos

```
busquedas 1──* apariciones *──1 ofertas 1──* analisis 1──* requisitos
                                                    1──* palabras_faltantes
gasto_diario (independiente, por fecha)
```

| Tabla | Una fila por | Columnas clave |
| --- | --- | --- |
| `ofertas` | oferta | fuente, empresa, modalidad, salario_mensual_usd, coincidencia_stack, encaje, estado_memoria |
| `busquedas` | reporte de búsqueda | fecha, hora, n_ofertas |
| `apariciones` | oferta dentro de una búsqueda | posicion, es_nueva, coincidencia_stack |
| `analisis` | análisis de IA | encaje, n_cumple, n_parcial, n_no_cumple, origen (búsqueda o manual) |
| `requisitos` | requisito de un análisis | tipo, estado, puntos (1 / 0,5 / 0), peso (2 obligatorio, 1 deseable) |
| `palabras_faltantes` | palabra que falta en un análisis | palabra (normalizada), palabra_original |
| `gasto_diario` | día | usd, analisis, usd_por_analisis |

## SQL

`consultas.sql` tiene 9 consultas: encaje por fuente, brechas más repetidas, cumplimiento de obligatorios (con `SUM() OVER ()`), embudo vistas → analizadas → postuladas → entrevistas → con oferta, salario por modalidad, tendencia por día, ofertas que se repiten sin analizar, gasto acumulado (función de ventana) y un control de calidad que recalcula el encaje desde los requisitos. Las pruebas comprueban que todas corren.

## Power BI (Power BI Desktop, gratis en Windows)

1. **Obtener datos → Texto/CSV** y carga los 7 CSV de `salidas/analitica/`. En Power Query revisa los tipos: fechas como *Fecha*, `salario_*`, `usd` y `puntos` como *Número decimal*.
2. **Vista de modelo**, relaciones de uno a varios:
   - `busquedas[busqueda_id]` → `apariciones[busqueda_id]`
   - `ofertas[oferta_id]` → `apariciones[oferta_id]`
   - `ofertas[oferta_id]` → `analisis[oferta_id]`
   - `analisis[analisis_id]` → `requisitos[analisis_id]` y → `palabras_faltantes[analisis_id]`
   Power BI adivina algunas relaciones por nombre de columna y a veces las crea como 1:1 en ambas direcciones (pasó con `analisis[oferta_id]` y con `gasto_diario[fecha]`). Todas deben quedar **1:\***, con filtro **Único**.

   Si los decimales se leen mal (`0.5` como `5`), los pasos "Tipo cambiado" se crearon antes de ajustar la configuración regional: reescríbelos con cultura `en-US` (`Table.TransformColumnTypes(..., "en-US")`).
3. Desactiva **Fecha y hora automáticas** (Opciones → Archivo actual → Carga de datos). Crea una tabla de fechas (**Modelado → Nueva tabla**), márcala como tabla de fechas y relaciónala con `apariciones[fecha]` y `gasto_diario[fecha]` (no con `busquedas` ni `analisis`, para no crear dos caminos de filtro):
   ```DAX
   Calendario =
   ADDCOLUMNS(
       CALENDAR(MIN(MIN(apariciones[fecha]), MIN(gasto_diario[fecha])), TODAY()),
       "Año", YEAR([Date]),
       "Mes", FORMAT([Date], "yyyy-mm"),
       "Semana", [Date] - WEEKDAY([Date], 2) + 1,
       "Día semana", FORMAT([Date], "ddd")
   )
   ```
4. Medidas DAX, en una tabla aparte `Medidas` (**Inicio → Especificar datos**, vacía):
   ```DAX
   Ofertas = DISTINCTCOUNT(ofertas[oferta_id])
   -- KEEPFILTERS: sin él, el filtro de fuente reemplaza al que pone un segmentador o un clic en "Remotive"
   Vistas = CALCULATE([Ofertas], KEEPFILTERS(ofertas[fuente] <> "Manual"))
   Analizadas = CALCULATE([Vistas], NOT ISBLANK(ofertas[encaje]))
   Ofertas 60+ = CALCULATE([Vistas], ofertas[encaje] >= 60)
   -- Cada etapa cuenta también las que ya pasaron a una posterior (el estado es el actual)
   Postuladas = CALCULATE([Vistas], ofertas[estado_memoria] IN {"postulada", "entrevista", "con_oferta", "rechazada"}) + 0
   Entrevistas = CALCULATE([Vistas], ofertas[estado_memoria] IN {"entrevista", "con_oferta"}) + 0
   Con oferta = CALCULATE([Vistas], ofertas[estado_memoria] = "con_oferta") + 0
   Encaje promedio = AVERAGE(ofertas[encaje])
   % obligatorios cumplidos =
       DIVIDE(
           CALCULATE(SUM(requisitos[puntos]), requisitos[tipo] = "obligatorio"),
           CALCULATE(COUNTROWS(requisitos), requisitos[tipo] = "obligatorio")
       )
   Encaje recalculado =
       DIVIDE(SUMX(requisitos, requisitos[puntos] * requisitos[peso]), SUM(requisitos[peso])) * 100
   Análisis donde falta = DISTINCTCOUNT(palabras_faltantes[analisis_id])
   Salario mensual USD = AVERAGE(ofertas[salario_mensual_usd])
   Apariciones = COUNTROWS(apariciones)
   Nuevas = CALCULATE([Apariciones], apariciones[es_nueva] = 1)
   Gasto USD = SUM(gasto_diario[usd])
   Costo por análisis = DIVIDE([Gasto USD], SUM(gasto_diario[analisis]))
   Gasto acumulado =
       CALCULATE([Gasto USD], FILTER(ALL(Calendario[Date]), Calendario[Date] <= MAX(Calendario[Date])))
   ```
   Control rápido en la **Vista de consulta DAX** (debe coincidir con las consultas 4 y 9 de `consultas.sql`):
   ```DAX
   EVALUATE ROW("Vistas", [Vistas], "Analizadas", [Analizadas], "60+", [Ofertas 60+], "Postuladas", [Postuladas])
   EVALUATE SUMMARIZECOLUMNS(analisis[analisis_id], analisis[encaje], "Recalculado", [Encaje recalculado])
   ```
   `Encaje recalculado` difiere del guardado en menos de 0,5: el analizador guarda el porcentaje redondeado.
5. Página sugerida:
   - Tarjetas: Ofertas, Encaje promedio, Ofertas 60+, Gasto USD.
   - Barras: Encaje promedio por `fuente`.
   - Barras horizontales: Top 10 `palabras_faltantes[palabra]` por número de análisis (qué aprender primero).
   - Embudo: vistas → analizadas → 60+ → postuladas → entrevistas → con oferta.
   - Líneas: apariciones por `Calendario[Date]`, con `es_nueva` como leyenda.
   - Tabla con formato condicional: `ofertas` con titulo, empresa, encaje y url (categoría de datos: *URL web*).
   - Segmentadores: fuente, modalidad, acepta_colombia.
6. Guarda el `.pbix` donde quieras dentro del proyecto (por ejemplo en `salidas/analitica/`, junto a los CSV, o en la raíz): git ignora todo `*.pbix` en cualquier carpeta porque el tablero lleva datos de la búsqueda. Cuando vuelvas a correr el ETL, usa **Actualizar**. Si mueves el `.pbix` o los CSV, Power BI pierde la ruta de origen: cámbiala en *Transformar datos → Configuración de origen de datos*.

## Excel

1. **Datos → Obtener datos → Desde archivo → Desde texto/CSV** para cada CSV (Power Query). Así los datos se actualizan con **Actualizar todo** después de correr el ETL.
2. Tabla dinámica sobre `ofertas`: filas `fuente`, valores *Promedio de encaje* y *Recuento de oferta_id*. Agrega un segmentador por `modalidad`.
3. En `apariciones`, trae el título de la oferta con `BUSCARX`:
   ```
   =BUSCARX([@oferta_id]; ofertas[oferta_id]; ofertas[titulo]; "sin dato")
   ```
4. Encaje ponderado de un análisis desde `requisitos`:
   ```
   =SUMAPRODUCTO((requisitos[analisis_id]=A2)*requisitos[puntos]*requisitos[peso]) / SUMAR.SI(requisitos[analisis_id]; A2; requisitos[peso])
   ```
5. Formato condicional (escala de 3 colores) en la columna `encaje`, y un gráfico dinámico de las palabras faltantes más repetidas.

## Para la hoja de vida

Lo que este proyecto demuestra lo pruebas tú construyendo el tablero y el libro de Excel. El ETL y el SQL ya están; el `.pbix` y el `.xlsx` son tuyos. Antes de escribir "Power BI" o "Excel avanzado" en la hoja de vida, ten hecho al menos lo de las secciones de arriba y una captura del tablero.
