-- Consultas de análisis sobre salidas/analitica/analitica.db (SQLite).
-- Correr todas:  sqlite3 salidas/analitica/analitica.db < analitica/consultas.sql
-- o una por una desde DB Browser for SQLite, DBeaver o la extensión SQLite de VS Code.

-- 1. ¿Qué fuente trae ofertas que encajan mejor?
SELECT fuente,
       COUNT(*)                                   AS ofertas,
       COUNT(encaje)                              AS analizadas,
       ROUND(AVG(encaje), 1)                      AS encaje_promedio,
       SUM(CASE WHEN encaje >= 60 THEN 1 ELSE 0 END) AS encaje_60_o_mas
FROM ofertas
GROUP BY fuente
ORDER BY encaje_promedio DESC;

-- 2. Brechas: palabras clave que más se repiten como faltantes (qué conviene aprender primero).
SELECT palabra,
       COUNT(DISTINCT analisis_id) AS analisis_donde_falta
FROM palabras_faltantes
GROUP BY palabra
HAVING COUNT(DISTINCT analisis_id) >= 2
ORDER BY analisis_donde_falta DESC, palabra;

-- 3. Requisitos obligatorios: qué tanto se cumplen, por estado.
SELECT estado,
       COUNT(*) AS requisitos,
       ROUND(100.0 * COUNT(*) / SUM(COUNT(*)) OVER (), 1) AS porcentaje
FROM requisitos
WHERE tipo = 'obligatorio'
GROUP BY estado
ORDER BY requisitos DESC;

-- 4. Embudo de la búsqueda: vistas -> analizadas -> buen encaje -> postuladas -> entrevistas -> con oferta.
-- El estado de una oferta es el actual, así que cada etapa cuenta también las que ya pasaron a una posterior:
-- «postuladas» incluye las que están en entrevista, con oferta o rechazadas. Una rechazada no dice si llegó a
-- entrevista, así que «entrevistas» puede quedar por debajo de la realidad.
SELECT COUNT(*)                                              AS vistas,
       COUNT(encaje)                                         AS analizadas,
       SUM(CASE WHEN encaje >= 60 THEN 1 ELSE 0 END)         AS encaje_60_o_mas,
       SUM(CASE WHEN estado_memoria IN ('postulada', 'entrevista', 'con_oferta', 'rechazada') THEN 1 ELSE 0 END) AS postuladas,
       SUM(CASE WHEN estado_memoria IN ('entrevista', 'con_oferta') THEN 1 ELSE 0 END) AS entrevistas,
       SUM(CASE WHEN estado_memoria = 'con_oferta' THEN 1 ELSE 0 END) AS con_oferta
FROM ofertas
WHERE fuente <> 'Manual';

-- 5. Salario mensual en USD por modalidad (solo ofertas que publican rango mensual o anual en USD).
SELECT modalidad,
       COUNT(*)                         AS ofertas_con_salario,
       ROUND(MIN(salario_min))          AS minimo,
       ROUND(AVG(salario_mensual_usd))  AS punto_medio_promedio,
       ROUND(MAX(salario_max))          AS maximo
FROM ofertas
WHERE salario_mensual_usd IS NOT NULL
GROUP BY modalidad;

-- 6. Tendencia: ofertas nuevas por día de búsqueda.
SELECT fecha,
       COUNT(*)                AS apariciones,
       SUM(es_nueva)           AS nuevas,
       COUNT(DISTINCT oferta_id) AS ofertas_distintas
FROM apariciones
GROUP BY fecha
ORDER BY fecha;

-- 7. Ofertas que vuelven a salir en varias búsquedas y nunca se analizaron (candidatas a revisar).
SELECT o.oferta_id, o.titulo, o.empresa, o.veces_vista, o.coincidencia_stack, o.url
FROM ofertas o
WHERE o.veces_vista >= 3
  AND o.encaje IS NULL
ORDER BY o.coincidencia_stack DESC, o.veces_vista DESC;

-- 8. Gasto de API: diario y acumulado (función de ventana).
SELECT fecha,
       usd,
       analisis,
       usd_por_analisis,
       ROUND(SUM(usd) OVER (ORDER BY fecha), 4) AS usd_acumulado
FROM gasto_diario
ORDER BY fecha;

-- 9. Control de calidad: el encaje guardado coincide con el que se recalcula desde los requisitos
--    (obligatorio pesa 2 y deseable 1, cumple vale 1 y parcial 0,5). Una diferencia indica un dato a revisar.
SELECT a.analisis_id,
       a.encaje                                                   AS encaje_guardado,
       ROUND(100.0 * SUM(r.puntos * r.peso) / SUM(r.peso))        AS encaje_recalculado,
       a.encaje - ROUND(100.0 * SUM(r.puntos * r.peso) / SUM(r.peso)) AS diferencia
FROM analisis a
JOIN requisitos r ON r.analisis_id = a.analisis_id
GROUP BY a.analisis_id, a.encaje
ORDER BY ABS(a.encaje - ROUND(100.0 * SUM(r.puntos * r.peso) / SUM(r.peso))) DESC;
