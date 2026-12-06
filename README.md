# Analizador de ofertas

Agente de IA en TypeScript que compara una oferta de trabajo con una hoja de vida. Para cada requisito de la oferta dice si el candidato lo cumple, **con la cita literal de la hoja de vida que lo prueba**, calcula el porcentaje de encaje y sugiere qué destacar en la postulación.

Construido con **LangChain.js v1** (`createAgent`), **Claude** (Anthropic), **Zod** para la salida estructurada y **Vitest** para pruebas y evaluación.

## El problema que resuelve

Adaptar la hoja de vida a cada vacante funciona, pero toma tiempo. Pedirle a un modelo de lenguaje "¿encajo en esta oferta?" es rápido, pero el modelo tiende a ser optimista: puede decir que alguien sabe Node.js porque sabe Next.js. Una respuesta así hace que te postules con información falsa.

Este agente está diseñado para **no inventar**:

1. **Cada requisito se busca en la hoja de vida** con la herramienta `buscar_en_hoja_de_vida` antes de decidir.
2. **La evidencia se verifica en código.** Si el modelo marca un requisito como cumplido y la cita no aparece literalmente en la hoja de vida, el requisito pasa a "no cumple" y se avisa.
3. **El encaje lo calcula el código, no el modelo**: los requisitos obligatorios pesan el doble que los deseables y un cumplimiento parcial vale la mitad.
4. Las palabras clave "faltantes" que sugiere el modelo se revisan contra la hoja de vida y se descartan las que sí aparecen.
5. **Los consejos de "qué destacar" y las cartas de postulación también llevan su cita**, y se comprueban igual: un consejo con una cita inventada se quita, y una carta con una cita inventada vuelve al preparador (`npm run verificar-carta`).

Es la regla que ningún agente del proyecto cruza: **nunca afirmar sobre el candidato algo que su hoja de vida no pruebe**. Dónde se comprueba y qué queda sin cubrir: [docs/regla-no-inventar.md](docs/regla-no-inventar.md).

```
oferta + hoja de vida ──> agente (Claude) ──> buscar_en_hoja_de_vida ──> análisis (Zod)
                                ▲                      │                       │
                                └── líneas literales ──┘                       ▼
                                          verificación en código: evidencia real + encaje calculado
```

## Requisitos

- Node.js 20 o superior (el CI y el desarrollo usan Node 24; con 20 no se ha probado)
- Una API key de Anthropic ([console.anthropic.com](https://console.anthropic.com/settings/keys))
- Python 3, **solo** para la analítica (`npm run analitica`): el ETL usa únicamente la biblioteca estándar, sin instalar paquetes (probado con Python 3.15)

## Instalación

```bash
npm install
cp .env.example .env.production   # luego edita .env.production y pon tu ANTHROPIC_API_KEY
```

### Entornos

El proyecto separa **desarrollo**, **pruebas** y **producción**, cada uno con sus llaves y sus datos ([docs/entornos.md](docs/entornos.md)). Un comando sin sufijo corre en **desarrollo**, que no tiene llave a propósito: sirve para `npm test` y para probar el filtro con `--analizar=0`. Para tu búsqueda real usa el sufijo `:prod` (`npm run buscar:prod`, `oferta:prod`, `olvidar:prod`, `analizar:prod`). Las pruebas con IA usan `npm run evaluar` y los scripts `:test`, con `.env.test`.

## Uso

Copia el texto de la oferta (de Get on Board, LinkedIn, etc.) en un archivo `.txt` y pásalo junto con tu hoja de vida en PDF o texto:

```bash
npm run analizar:test -- ofertas/fullstack-logistica.txt ejemplos/hoja-de-vida-laura.txt   # entorno de pruebas (con tu hoja real: analizar:prod)
```

Salida (resumida):

```
Full Stack Developer — Rutaviva
Encaje: 31 %

Requisitos obligatorios:
  ~ 4 años o más de experiencia en desarrollo web  ← "Desarrolladora Frontend — Tiendas Aurora (comercio electrónico) · mar. 2024 – actualidad"
  ✘ Backend con Node.js (Express o NestJS)
  ✘ Bases de datos relacionales, en especial PostgreSQL
  ✔ Frontend con React  ← "Construí el catálogo y el carrito de compras con React, TypeScript y Redux Toolkit."
  ✘ Contenedores con Docker

Palabras clave de la oferta que no están en tu hoja de vida: Node.js, Express, NestJS, PostgreSQL, Docker, AWS, React Native

Advertencias:
  - No aparece ninguna base de datos relacional ni PostgreSQL. Firebase/Firestore es NoSQL y no lo sustituye.
```

El JSON completo queda en `salidas/`.

## Revisar que tu hoja de vida se lea bien

Antes de postular, comprueba qué saca un lector automático (como el de un ATS) de tu PDF. No usa IA, no gasta créditos y no guarda nada:

```bash
npm run legibilidad -- mi-hoja-de-vida.pdf           # agrega --texto para ver el texto tal como salió
```

Muestra lo que reconoció (correo, teléfono, enlaces, secciones con su número de líneas, periodos de fechas y palabras) y lo que conviene arreglar:

- **Problemas** (el comando termina con código 1): casi no sale texto (PDF escaneado o imagen), no hay correo legible, o un título de sección sale con las letras separadas («E X P E R I E N C I A», lo que pasa con el espaciado entre letras) y el ATS no lo reconoce.
- **Para revisar**: falta el teléfono, el correo sale al final del texto (pasa con los cuadros de texto de Word, aunque en la página se vea arriba), falta un título estándar de Experiencia, Formación o Habilidades, una sección sale vacía (suele pasar con tablas o columnas), la experiencia no tiene fechas, hay íconos que salen como caracteres ilegibles, letras unidas (ligaduras como «ﬁ») o palabras pegadas.

Es aproximada: cada ATS usa su propio lector de PDF y esta prueba usa el del proyecto. Revisa la legibilidad, no la calidad del contenido ni el encaje con una oferta. El código está en `src/legibilidad.ts`.

## Revisar cómo está contada tu hoja de vida

La prueba anterior mira si un ATS la lee; esta mira lo que verá un reclutador, sección por sección. Tampoco usa IA, ni gasta créditos, ni guarda nada:

```bash
npm run revisar-contenido -- mi-hoja-de-vida.pdf
```

Señala, con la frase citada y el cargo al que pertenece:

- **Perfil**: muy corto (menos de 25 palabras), muy largo (más de 120) o con lugares comunes («proactivo», «apasionado», «orientado a resultados»…).
- **Experiencia y proyectos**: un cargo sin descripción, un cargo con varias viñetas y ninguna cifra, más de 8 viñetas en un cargo, viñetas que abren con «responsable de», «apoyo en», «participé»… (dicen que estabas ahí, no qué hiciste), viñetas de más de 45 palabras y el mismo verbo al inicio de 3 viñetas o más.
- **Habilidades**: menos de 6 términos, más de 60 o repetidos. **Formación**: sin ningún año. **Idiomas**: un idioma sin nivel.

También cuenta cuántas viñetas traen una cifra. La revisión **no inventa ni sugiere números**: si no tienes el dato, cuenta el resultado con palabras. Y no juzga si lo que dices es verdad.

Es una revisión por reglas y es aproximada. Un PDF no guarda las viñetas, así que las reconstruye uniendo las líneas partidas y puede equivocarse, por ejemplo contando como dos viñetas una que tiene dos frases en líneas separadas. Léela con criterio. El código está en `src/contenido.ts`.

## Buscar ofertas automáticamente

```bash
npm run buscar:prod -- mi-hoja-de-vida.pdf               # busca, filtra y analiza las 5 mejores
npm run buscar:prod -- mi-hoja-de-vida.pdf --analizar=0  # solo el filtro, sin gastar créditos
```

(Las demás líneas de esta sección usan `npm run buscar` sin sufijo para abreviar; para tu búsqueda real agrega `:prod`.)

Busca en varias fuentes (carpeta `src/fuentes/`) y trabaja en dos pasadas para no gastar de más:

| Fuente | Cómo se consulta | Notas |
| --- | --- | --- |
| Get on Board (`getonbrd`) | [API pública](https://www.getonbrd.com/api/v0), una búsqueda por palabra clave | Trae el nivel (junior, semi senior...) y los países. |
| Remotive (`remotive`) | [API pública](https://remotive.com/api/remote-jobs), **una sola petición** por búsqueda | No publica el nivel: se deduce del título. Las ofertas llegan con 24 h de retraso y el reporte nombra a Remotive como fuente, como piden sus condiciones. Pide no consultarla más de 4 veces al día. **La API gratuita devuelve solo 10 ofertas**, así que aporta poco. |
| Greenhouse (`greenhouse`) | [API pública de tableros](https://developers.greenhouse.io/job-board.html), una petición por empresa | Lee las empresas de `greenhouse-empresas.json` (hoy 7 con vacantes en Colombia o Latinoamérica). El nivel se deduce del título y la fecha es la de primera publicación (usa `--dias=90` para ver vacantes más antiguas que siguen abiertas). |

1. **Filtro sin IA:** se queda con ofertas **junior o sin experiencia** (y semi senior o sin nivel indicado si hay pocas), publicadas en los últimos 30 días, que se pueden postular desde Colombia (remoto, o híbrido/presencial en Colombia). Descarta títulos senior o de liderazgo, cargos que no son de desarrollo y ofertas con menos de 2 tecnologías de tu stack. Ordena por qué parte de la tecnología que piden aparece en tu hoja de vida, con un extra para las junior.
2. **Análisis con IA:** solo las mejores pasan por el analizador (`--analizar=N`).

El reporte queda en `salidas/busqueda-AAAA-MM-DD-HHMM.md` (con la hora, para no pisar una búsqueda anterior del mismo día) con enlaces, nivel, ubicación, salario, encaje y qué te falta en cada una.

Opciones: `--dias=60`, `--solo-junior`, `--consultas="react,node,typescript"`, `--sin-cache`, `--fuentes=getonbrd,remotive,greenhouse` (por defecto todas; por ejemplo `--fuentes=getonbrd,greenhouse` para no tocar Remotive), `--sin-ingles`, `--sin-ingles=estricto` y `--en-dolares` (ver abajo). `--analizar` admite como máximo 25 por búsqueda. `--prueba` revisa que las fuentes respondan sin guardar la memoria ni el reporte (lo usa el auditor de fuentes).

#### Sin inglés y pago en dólares

El reporte muestra dos columnas, **Pago** (USD, COP o no dice) e **Inglés** (lo piden, deseable, no hace falta, oferta en inglés o no lo dice), deducidas del texto de cada oferta. Dos opciones las vuelven filtros:

- `--sin-ingles`: quita las ofertas que piden inglés. Las que lo marcan como deseable o no lo mencionan se quedan.
- `--sin-ingles=estricto`: además quita las que están **escritas en inglés** aunque no lo mencionen, porque se espera que lo manejes. Casi todo lo de Remotive y Greenhouse queda fuera con esta opción; Get on Board, que publica en español, es donde más queda.
- `--en-dolares`: deja solo las que dicen pagar en dólares (salario en USD, «USD» o «dólares» en el texto). Get on Board y Remotive publican el salario en dólares; si una oferta no dice cuánto pagan, no entra con esta opción.

```bash
npm run buscar -- mi-hoja-de-vida.pdf --sin-ingles --en-dolares --analizar=0
```

Son pistas, no garantías: una oferta que no menciona el inglés puede hacer la entrevista en inglés, y una que no dice el salario puede pagar en dólares. Confírmalo en la oferta antes de postular. El código está en `src/requisitos.ts`.

Para sumar otra empresa de Greenhouse, agrega su `token` (el nombre al final de `job-boards.greenhouse.io/<token>`) a `greenhouse-empresas.json`. Para sumar otro sitio: crea `src/fuentes/<nombre>.ts` que exporte un `Fuente` (ver `src/fuentes/tipos.ts`), con pruebas, y agrégala a `src/fuentes/index.ts`. Usa solo APIs o feeds oficiales. LinkedIn no se consulta: sus reglas prohíben el acceso automatizado.

### Equipo de agentes (Claude Code)

El proyecto incluye un equipo de subagentes y tres comandos para Claude Code. Viven en dos carpetas **a propósito**:

- `equipo-agentes/` es la fuente: ahí se edita. Ningún agente puede modificarla, para que no pueda darse más permisos a sí mismo ([docs/permisos-agentes.md](docs/permisos-agentes.md)).
- `.claude/` es la copia que Claude Code lee. Ya viene en el repositorio, así que al clonarlo no hay que copiar nada.

Solo cuando cambies algo en `equipo-agentes/`, vuelve a copiarlo a `.claude/` desde la raíz del proyecto:

```bash
xcopy equipo-agentes .claude /E /I /Y
```

Si se te olvida, `npm test` falla (`tests/equipo-sincronizado.test.mjs`) y te dice qué archivo no coincide.

El equipo tiene un jefe, `analizador-ofertas`: corre la búsqueda y el análisis, decide qué miembro trabaja y es el único que habla contigo. Los otros cuatro solo le responden a él, y todo lo irreversible (cambiar código, conectar o quitar fuentes, marcar ofertas, postularse) pasa por tu aprobación.

| Agente | Qué hace | Qué puede tocar |
| --- | --- | --- |
| `analizador-ofertas` (jefe) | Corre búsquedas y análisis, reparte el trabajo, verifica los borradores y te resume todo | Código ya aprobado y la memoria vía `npm run oferta`; te pregunta antes de lo irreversible o de gastar de más |
| `auditor-fuentes` | Revisa si una fuente dejó de responder y propone el arreglo mínimo | Solo `src/fuentes/`; prueba con la hoja de vida de ejemplo y sin IA (`--prueba`) |
| `afinador-prefiltro` | Revisa qué descarta el filtro según tus decisiones y propone un ajuste con su prueba | Solo lectura |
| `explorador-plataformas` | Busca plataformas de empleo nuevas y evalúa si se pueden conectar de forma legítima | La web; no ve tu hoja de vida, tu memoria ni tus reportes |
| `preparador-postulacion` | Escribe el borrador de carta y respuestas de una oferta que escojas | Solo `salidas/postulaciones/`; nunca envía nada |

Cada borrador del preparador marca cada afirmación sobre ti con su cita de la hoja de vida, `[[así]]`. Antes de mostrártelo, el jefe corre:

```bash
npm run verificar-carta -- salidas/postulaciones/<empresa>-<fecha>.md mi-hoja-de-vida.pdf
```

Si una cita no aparece en tu hoja de vida, el borrador vuelve al preparador. Si todas aparecen, deja al lado la versión `-lista.md`, sin marcas, y te muestra las frases con cifras o tecnologías que no traen cita, para que las revises tú.

## Adaptar tu hoja de vida a una oferta

Antes de escribir nada, el jefe corre `adaptar-cv`. También puedes correrlo tú. No usa IA, no gasta créditos y **no escribe ni una palabra nueva**: solo sube primero lo que tu hoja de vida ya dice y que se parece a la oferta.

```bash
npm run adaptar-cv -- mi-hoja-de-vida.pdf oferta.txt                                            # lo muestra
npm run adaptar-cv -- mi-hoja-de-vida.pdf oferta.txt --guardar salidas/postulaciones/acme-cv.md   # lo guarda
```

- Dice qué tecnologías pide la oferta, cuáles tiene tu hoja de vida y cuáles **no tienes (no las afirmes)**.
- Dentro de cada cargo sube primero las viñetas que hablan de lo que pide la oferta. La Experiencia conserva su orden cronológico.
- Ordena los proyectos por parecido con la oferta (los que no se parecen puedes quitarlos) y pone primero las habilidades que la oferta nombra.
- Avisa si tienes una tecnología que la oferta pide y tu perfil no la nombra.

Todo el texto sale copiado de tu hoja de vida. Lo que sí hay que redactar, un perfil escrito para la oferta, lo hace `preparador-postulacion` en su sección `## Perfil adaptado`, con cada frase citada entre `[[ ]]` y comprobada con `verificar-carta`.

Límite: solo reconoce las tecnologías del diccionario de `src/prefiltro.ts`, y no distingue lo indispensable de «será un plus». No entiende sinónimos ni funciones («liderar», «atención al cliente»). El código está en `src/adaptar.ts`.

Para trabajar directamente con el jefe:

```bash
claude --agent analizador-ofertas
```

Quién decide qué y qué puede tocar cada uno: [docs/jerarquia-agentes.md](docs/jerarquia-agentes.md). Cómo se pasan información el jefe y los miembros (formato de encargo y de entrega, archivos compartidos): [docs/comunicacion-agentes.md](docs/comunicacion-agentes.md). A qué tiene acceso cada uno y cómo se hace cumplir: [docs/permisos-agentes.md](docs/permisos-agentes.md).

Los comandos también ponen a la sesión en el papel de jefe. En Claude Code dentro de este proyecto:

| Comando | Qué hace |
| --- | --- |
| `/buscar-ofertas <hoja-de-vida>` | Corre la búsqueda, resume las mejores y, si escoges alguna, prepara los borradores de postulación (`preparador-postulacion`). Nunca envía nada. |
| `/nuevas-plataformas <enfoque>` | `explorador-plataformas` busca y evalúa plataformas nuevas (acceso, condiciones de uso, cobertura) y tú decides cuáles conectar. |
| `/afinar-prefiltro` | `afinador-prefiltro` revisa tus decisiones (`memoria/`) y propone ajustes al filtro, con su prueba, para que los apruebes. |

`auditor-fuentes` entra solo cuando una fuente falla o devuelve 0 ofertas.

### Límite de gasto

Cada análisis cuesta dinero en la API de Anthropic, así que el gasto tiene topes:

- **Por día y por mes**, en el `.env` de cada entorno: `LIMITE_USD_DIA=2` y `LIMITE_USD_MES=20` (dólares). Antes de cada análisis se revisa que lo gastado más lo que cuesta un análisis (el mayor entre el promedio y el más caro de los últimos 10) no pase el límite; si no cabe, no se analiza. Cada entorno lleva su propio registro de gasto.
- **Por corrida**: máximo 25 análisis por búsqueda, y la evaluación acepta de 1 a 5 repeticiones y no empieza si no le alcanza el presupuesto.
- **Por análisis**: tope de tokens, de pasos del agente, de tiempo (3 minutos) y de largo de los textos.

La búsqueda y `npm run analizar` muestran cuánto costó cada análisis y cuánto llevas hoy. Pon también un límite mensual en la consola de Anthropic (*Settings → Limits*): es el único tope que no se puede saltar. Detalle: [docs/limite-de-gasto.md](docs/limite-de-gasto.md).

### Memoria entre búsquedas

La búsqueda recuerda, en `memoria/memoria.json` en producción (y en `datos/<entorno>/memoria/` en los otros entornos; local, ignorado por git):

- **Qué ofertas ya viste**: el reporte marca con 🆕 las nuevas desde la última búsqueda.
- **Tus decisiones y en qué etapa va cada postulación**: las ofertas a las que te postulaste, que descartaste o que van en proceso (entrevista, con oferta, rechazada) no vuelven a salir.
- **Los análisis ya hechos**: no se pagan dos veces. Se vuelven a pedir solos si cambia tu hoja de vida, el prompt o el modelo.

```bash
npm run oferta:prod -- <id> postulada         # o descartada, guardada; el id sale en el reporte
npm run oferta:prod -- <id> descartada --motivo="no es remoto de verdad"
npm run oferta:prod -- <id> entrevista --fecha=2026-12-10T15:00   # la fecha es opcional (también AAAA-MM-DD)
npm run oferta:prod -- <id> con_oferta        # te hicieron una oferta de trabajo
npm run oferta:prod -- <id> rechazada --motivo="buscan más años de experiencia"   # la empresa dijo que no
npm run oferta:prod -- --lista                # historial (--estado=entrevista para filtrar)
npm run olvidar:prod -- --cache               # borra los análisis guardados; también --oferta=<id> o --todo --confirmar
```

Qué se guarda, qué no y por qué: [docs/memoria.md](docs/memoria.md).

Lo que se encontró al usarlo (octubre 2026): de ~550 ofertas de desarrollo en Get on Board, **solo 1 era junior** y se podía postular desde Colombia en los últimos 30 días; casi todo es semi senior o senior. Por eso el filtro completa con semi senior en vez de devolver una lista vacía.

### Analítica (Power BI, Excel y SQL)

Un ETL en Python deja lo que el analizador va guardando (memoria, reportes de búsqueda, análisis y gasto) en CSV y en una base SQLite, listo para armar un tablero en **Power BI** o **Excel** o consultarlo con SQL: qué fuente trae mejores ofertas, qué habilidades faltan más seguido, cuánto pagan y cuánto cuesta cada análisis.

```bash
npm run analitica:prod   # con tus datos reales (memoria/ y salidas/); el resultado queda en salidas/analitica/
npm run analitica        # entorno de desarrollo (datos/development/)
```

La salida sale de tu búsqueda personal, así que git la ignora, igual que cualquier `.pbix`. Qué limpia el ETL, el modelo de datos, las 9 consultas SQL y la guía paso a paso de Power BI y Excel: [analitica/README.md](analitica/README.md).

## Pruebas y evaluación

```bash
npm test               # pruebas sin IA: búsqueda, verificación de evidencias, encaje, puntaje y permisos de los agentes (no gastan créditos)
npm run test:analitica # pruebas del ETL de analítica (Python, con datos de ejemplo)
npm run evaluar -- 3   # corre el agente 3 veces por oferta y mide aciertos e invenciones (entorno de pruebas: .env.test)
```

La evaluación compara la salida del agente con lo que debería concluir para cada requisito, escrito a mano en `casos/<oferta>.json`. Cuando hay una ambigüedad real (la candidata tiene unos 3 años y la oferta pide 4) se acepta más de una respuesta, pero **nunca "cumple" si no se cumple**.

La métrica más importante es **invenciones**: cuántas veces el agente dijo "cumple" sobre algo que la hoja de vida no prueba.

### Resultados

4 ofertas pensadas con trampas (Next.js no es Node.js, Firebase no es PostgreSQL, B1 no es C1, React no es React Native, una oferta de diseño para una desarrolladora) contra la hoja de vida de ejemplo. Modelo `claude-sonnet-5-5`, 3 intentos por oferta.

| Oferta | Requisitos bien clasificados | Invenciones | Encaje |
| --- | --- | --- | --- |
| frontend-fintech | 100 % | 0 | 93 % |
| fullstack-logistica | 100 % | 0 | 30 % |
| ai-engineer | 100 % | 0 | 8 % |
| disenador-ux | 100 % | 0 | 30 % |

**Qué cambió y por qué.** La primera evaluación dio 81 de 84 requisitos bien clasificados y 0 invenciones. Los 3 errores eran el mismo en los 3 intentos: en la oferta de AI Engineer marcaba "Integración con APIs de LLM" como **parcial** porque la hoja de vida menciona "consumo de API REST". No es una invención, pero sí una lectura engañosa. Se precisó en las instrucciones qué cuenta como parcial (la misma habilidad a menor nivel o una tecnología hermana, nunca una experiencia general). Después del cambio: 84 de 84.

**Instrucciones sin ambigüedad (noviembre 2026).** Se reescribieron las 10 reglas del prompt para que cada una tenga una sola lectura: qué cuenta como un requisito (uno por cosa comprobable; las alternativas con "o" son uno solo), una lista cerrada de señales de "deseable", hasta 2 búsquedas extra solo con otras formas de escribir lo mismo, los tres únicos casos de "parcial", cómo sumar años (periodos solapados una vez, redondeo hacia abajo), idiomas comparados en la escala MCER y una evidencia obligatoria también en "parcial". La clasificación siguió en 84 de 84 con 0 invenciones. El encaje sí cambió: ai-engineer bajó de 18 % a 8 % (lo más probable es la regla de idiomas: pide inglés C1 y la hoja de vida dice B1, dos niveles abajo, que antes el prompt ponía como ejemplo de "parcial" y ahora es "no cumple"), y disenador-ux subió de 22 % a 30 % (no se revisó requisito por requisito qué lo movió). También quedó más estable entre intentos: frontend-fintech pasó de 93–96 % a 93 % en los tres.

**Consejos con cita (noviembre 2026).** Desde que cada consejo de "qué destacar" debe traer su cita de la hoja de vida, la evaluación también los cuenta: 45 consejos válidos y 0 quitados por cita inventada, con la clasificación todavía en 84 de 84 y 0 invenciones. El encaje de fullstack-logistica quedó estable en 30 % (antes variaba entre 30 y 35 %).

**Con cautela:** son 4 ofertas y una hoja de vida ficticias, escritas para esta evaluación por la misma persona que escribió el agente. La verificación de evidencias no rechazó nada en estas corridas: el modelo citó bien. Está para cuando no lo haga, y tiene sus propias pruebas en `tests/verificar.test.ts`.

## Estructura

```
src/
  fuentes/          una fuente por sitio (getonbrd, remotive, greenhouse) y su registro; ver tipos.ts
  agente.ts         crea el agente (modelo, herramienta, instrucciones, esquema) y sus topes por análisis
  hojaDeVida.ts     normalización, búsqueda en la hoja de vida + herramienta para el agente
  verificar.ts      rechaza evidencias y consejos con citas inventadas y calcula el encaje
  carta.ts          comprueba las [[citas]] de los borradores de postulación
  esquema.ts        forma del JSON de salida (Zod)
  gasto.ts          costo de cada análisis y límite por día y por mes
  memoria.ts        historial de ofertas y caché de análisis entre búsquedas
  entorno.ts        entornos de desarrollo, pruebas y producción, y sus rutas
  iniciar.ts        carga el .env del entorno y avisa en cuál corre
  prefiltro.ts      filtro sin IA: nivel, fecha, ubicación, títulos y stack
  requisitos.ts     deduce si piden inglés y si pagan en dólares (filtros --sin-ingles y --en-dolares)
  reporte.ts        arma el reporte de la búsqueda
  documentos.ts     lee PDF o texto
  legibilidad.ts    prueba sin IA de qué saca un lector automático (ATS) de la hoja de vida
  adaptar.ts        hoja de vida adaptada a una oferta: reordena lo que ya dice, sin escribir nada nuevo
  contenido.ts      revisión sin IA de cómo está contada la hoja de vida (perfil, viñetas, cifras, habilidades)
  puntaje.ts        compara la salida con lo esperado
  argumentos.ts     lee y valida las opciones de la línea de comandos
  analizar.ts       comando para una oferta
  buscar.ts         comando de búsqueda
  oferta.ts         marca en qué etapa va cada oferta: guardada, postulada, entrevista, con oferta, rechazada o descartada
  olvidar.ts        borra memoria o caché
  evaluar.ts        comando de evaluación
  verificarCarta.ts comando que revisa un borrador de postulación
  revisarLegibilidad.ts comando de la prueba de legibilidad
  revisarContenido.ts comando de la revisión de contenido
  adaptarCV.ts      comando que adapta la hoja de vida a una oferta
docs/               jerarquía, comunicación y permisos del equipo, límite de gasto, regla de no inventar, memoria y entornos
equipo-agentes/     fuente de los subagentes, comandos, control de permisos (hooks/) y settings.json de Claude Code; se copian a .claude/
.claude/            la copia que lee Claude Code (idéntica a equipo-agentes/; lo comprueba npm test)
analitica/          ETL en Python (CSV y SQLite), consultas SQL, pruebas y guía de Power BI y Excel
greenhouse-empresas.json  empresas de Greenhouse que se consultan
ofertas/            ofertas de ejemplo con empresas ficticias (en la raíz) y vacantes reales de Aspen en Bogotá (en aspen/)
casos/              lo que el agente debería concluir, escrito a mano (solo para las ofertas de ejemplo)
ejemplos/           hoja de vida de ejemplo (persona ficticia)
tests/              pruebas con Vitest
```

## Límites conocidos

- La oferta se pega como texto; no descarga ofertas desde una URL.
- PDFs escaneados (imágenes) no tienen texto.
- Los años de experiencia los calcula el modelo a partir de las fechas; con fechas ambiguas puede equivocarse.
- La evaluación usa datos ficticios; falta medir con ofertas y hojas de vida reales.
- El extractor de PDF quita el guion cuando una palabra se parte al final de una línea («AES-256-GCM» cortado en «AES-» y «256-GCM» queda «AES256-GCM»; «multi-tenant», «multitenant»), así que una cita bien copiada del PDF original puede no coincidir con el texto extraído. En una hoja de vida hecha en HTML se evita con `white-space: nowrap` en esos términos.
- Una frase puede ir más allá de su cita («lideré» cuando la cita dice «construí»); ver [docs/regla-no-inventar.md](docs/regla-no-inventar.md).

## Configuración

| Variable | Para qué | Por defecto |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | Clave de la API de Anthropic | (obligatoria) |
| `ANTHROPIC_MODEL` | Modelo de Claude a usar | `claude-sonnet-5-5` |
| `LIMITE_USD_DIA` | Gasto máximo en la API por día, en dólares | `2` |
| `LIMITE_USD_MES` | Gasto máximo en la API por mes, en dólares | `20` |
| `APP_ENV` | Entorno (`development`, `test`, `production`); lo ponen los scripts `:test` y `:prod` | `development` |

Cada entorno lee sus variables de su propio archivo: `.env.production`, `.env.test` o `.env.development` (ver [docs/entornos.md](docs/entornos.md)).
