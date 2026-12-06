import { normalizar } from "./hojaDeVida.js";
import { MESES, revisarLegibilidad, type ClaveSeccion } from "./legibilidad.js";

/**
 * Revisión de contenido: ¿está bien contada la hoja de vida? Por reglas, sin IA y sin juzgar si es verdad.
 * Mira cada sección (perfil, cargos y viñetas, habilidades, formación, idiomas) y señala lo que un reclutador
 * suele notar: viñetas que cuentan tareas sin resultado, cargos sin una sola cifra, viñetas larguísimas,
 * lugares comunes en el perfil, listas de habilidades repetidas o interminables, idiomas sin nivel.
 *
 * Nunca propone cifras ni logros: solo dice dónde falta decirlos. Lo que se escriba debe poder respaldarse.
 * Separar viñetas desde el texto de un PDF es una aproximación: el extractor pierde los puntos de lista y
 * parte las líneas donde acaba la página, así que se reconstruyen por puntuación y mayúsculas.
 */

export interface Observacion {
  /** Título del cargo o proyecto donde aparece; vacío si es de toda la sección. */
  cargo?: string;
  /** Inicio de la viñeta o frase señalada. */
  cita?: string;
  mensaje: string;
}

export interface SeccionRevisada {
  clave: ClaveSeccion;
  nombre: string;
  resumen: string;
  observaciones: Observacion[];
}

export interface Contenido {
  secciones: SeccionRevisada[];
  /** Viñetas encontradas en Experiencia y Proyectos, y cuántas traen una cifra. */
  vinetas: number;
  conCifra: number;
}

/** Más de esto en una viñeta son unas 3 líneas de hoja carta a 9 pt: se lee en diagonal. */
export const MAX_PALABRAS_VINETA = 45;
const MAX_VINETAS_CARGO = 8;
const PERFIL_CORTO = 25;
const PERFIL_LARGO = 120;
const HABILIDADES_POCAS = 6;
const HABILIDADES_MUCHAS = 60;

/** Aperturas que dicen que estabas ahí, no qué hiciste ni qué cambió. Se comparan normalizadas. */
const APERTURAS_DEBILES = [
  "responsable de", "encargad", "a cargo de", "funciones", "tareas", "labores", "apoyo en", "apoye",
  "ayude", "participe", "colabore", "colaboracion", "manejo de", "trabaje en", "me encargue",
];

/** Frases que casi todos los perfiles traen. `patron` se busca en el texto normalizado (sin tildes). */
const LUGARES_COMUNES = [
  { patron: /\bproactiv/, texto: "proactivo" },
  { patron: /\bdinamic/, texto: "dinámico" },
  { patron: /\bapasionad/, texto: "apasionado" },
  { patron: /\borientad[oa] a resultados/, texto: "orientado a resultados" },
  { patron: /\btrabajo en equipo/, texto: "trabajo en equipo" },
  { patron: /\bmultitarea/, texto: "multitarea" },
  { patron: /\bcomprometid/, texto: "comprometido" },
  { patron: /\bexcelentes habilidades/, texto: "excelentes habilidades" },
  { patron: /\bpersona responsable/, texto: "persona responsable" },
];

const PALABRAS_VACIAS = new Set(["desarrollo", "proyecto", "sistema", "sitio", "plataforma", "herramienta", "agente", "prototipo"]);

const IDIOMAS = "ingl[eé]s|portugu[eé]s|franc[eé]s|alem[aá]n|italiano|chino|japon[eé]s|catal[aá]n";
const NIVEL =
  "b1|b2|c1|c2|a1|a2|b[aá]sico|intermedio|avanzado|nativo|fluido|conversacional|profesional|biling[uü]e|native|fluent|intermediate|advanced|basic";

const GLIFO = /^[•▪●◦‣*\-–—]\s+/u;
const palabrasDe = (t: string) => t.split(/\s+/).filter(Boolean).length;
const empiezaMayuscula = (t: string) => /^[\p{Lu}\d¿¡"“(]/u.test(t);
const terminaEnPunto = (t: string) => /[.!?]$/.test(t);
const terminaEnEnlace = (t: string) => /\b[\w-]+\.(?:com|io|app|blog|dev|net|org|co)(?:\/\S*)?$/i.test(t);

/** Una línea que acaba en una fecha: «… — RIME jul. 2026 – actualidad», «… oct. – nov. 2026», «… nov. 2026». */
const FIN_DE_FECHA = new RegExp(
  `(?<![\\p{L}\\d])(?:(?:${MESES})\\.?\\s*(?:(?:19|20)\\d{2})?\\s*[-–—]\\s*)?(?:(?:${MESES})\\.?\\s*)?` +
    `(?:(?:19|20)\\d{2}|actualidad|actual|presente|hoy|present|current)\\s*$`,
  "iu",
);

const esTituloDeCargo = (l: string) => !GLIFO.test(l) && palabrasDe(l) <= 18 && !terminaEnPunto(l) && FIN_DE_FECHA.test(l);

/** La línea de debajo del título que nombra el rubro, el stack o el enlace («SaaS de agenda · plataforma-agenda.blog»). */
function esLineaDeContexto(linea: string, siguiente: string): boolean {
  return (
    !GLIFO.test(linea) &&
    !/[.!?:]$/.test(linea) &&
    palabrasDe(linea) <= 16 &&
    (GLIFO.test(siguiente) || empiezaMayuscula(siguiente))
  );
}

/** Reconstruye las viñetas de un cargo desde líneas de texto extraído (con o sin puntos de lista). */
export function vinetasDe(lineas: string[]): string[] {
  const l = lineas.length > 1 && esLineaDeContexto(lineas[0]!, lineas[1]!) ? lineas.slice(1) : lineas;
  const salida: string[] = [];
  for (const linea of l) {
    const conGlifo = GLIFO.test(linea);
    const texto = linea.replace(GLIFO, "").trim();
    const previa = salida.at(-1);
    const previaTermino = previa !== undefined && (terminaEnPunto(previa) || terminaEnEnlace(previa));
    if (previa === undefined || conGlifo || (previaTermino && empiezaMayuscula(texto))) salida.push(texto);
    else salida[salida.length - 1] = `${previa} ${texto}`;
  }
  return salida;
}

/** ¿Trae un número que cuenta algo (una cantidad, un porcentaje, un tiempo)? Los años, enlaces y nombres como AES-256 no cuentan. */
export function tieneCifra(texto: string): boolean {
  return texto
    .split(/\s+/)
    .some((t) => /^\(?\d+(?:[.,]\d+)*(?:\/\d+)?%?[)\.,;:]*$/.test(t) && !/^\(?(?:19|20)\d{2}[)\.,;:]*$/.test(t));
}

const recorte = (t: string, max = 8) => {
  const p = t.split(/\s+/);
  return `«${p.slice(0, max).join(" ")}${p.length > max ? "…" : ""}»`;
};

export interface Cargo {
  titulo: string;
  cuerpo: string[];
}

/** «OTROS PROYECTOS», «AGENTES DE IA Y OTROS PROYECTOS»: un título de sección que no reconocimos, no una viñeta. */
const esTituloSuelto = (l: string) => /^[\p{Lu}\s&/,-]+$/u.test(l) && palabrasDe(l) >= 2 && palabrasDe(l) <= 8;

export function cargosDe(lineas: string[], tituloPorDefecto: string): Cargo[] {
  const cargos: Cargo[] = [];
  let actual: Cargo | undefined;
  for (const l of lineas) {
    if (esTituloSuelto(l)) continue;
    if (esTituloDeCargo(l)) {
      actual = { titulo: l.replace(/\s+/g, " "), cuerpo: [] };
      cargos.push(actual);
    } else {
      if (!actual) {
        actual = { titulo: tituloPorDefecto, cuerpo: [] };
        cargos.push(actual);
      }
      actual.cuerpo.push(l);
    }
  }
  return cargos;
}

function revisarCargos(clave: "experiencia" | "proyectos", nombre: string, lineas: string[]) {
  const observaciones: Observacion[] = [];
  const cargos = cargosDe(lineas, nombre);
  const aperturas = new Map<string, { veces: number; original: string }>();
  let total = 0;
  let conCifra = 0;

  for (const cargo of cargos) {
    const vinetas = vinetasDe(cargo.cuerpo);
    const cifradas = vinetas.filter(tieneCifra).length;
    total += vinetas.length;
    conCifra += cifradas;

    if (vinetas.length === 0) {
      observaciones.push({ cargo: cargo.titulo, mensaje: "No tiene descripción. Cuenta en 2 o 3 viñetas qué hiciste y qué resultó." });
      continue;
    }
    if (vinetas.length >= 2 && cifradas === 0) {
      observaciones.push({
        cargo: cargo.titulo,
        mensaje:
          "Ninguna viñeta trae una cifra. Agrega las que puedas respaldar (cuántos usuarios, cuánto tiempo se ahorró, " +
          "cuántas pruebas, qué mejoró). Si no tienes el número, no lo inventes: cuenta el resultado con palabras.",
      });
    }
    if (vinetas.length > MAX_VINETAS_CARGO) {
      observaciones.push({
        cargo: cargo.titulo,
        mensaje: `Tiene ${vinetas.length} viñetas. Quédate con las 4 o 5 que más se parezcan a lo que piden las ofertas.`,
      });
    }

    for (const v of vinetas) {
      const n = normalizar(v);
      const debil = APERTURAS_DEBILES.find((a) => n.startsWith(a));
      if (debil) {
        observaciones.push({
          cargo: cargo.titulo,
          cita: recorte(v),
          mensaje:
            "Dice que estabas ahí, no qué hiciste tú ni qué cambió. Empieza con un verbo de acción (construí, reduje, automaticé…) " +
            "y cuenta tu parte y el resultado.",
        });
      }
      const palabras = palabrasDe(v);
      if (palabras > MAX_PALABRAS_VINETA) {
        observaciones.push({
          cargo: cargo.titulo,
          cita: recorte(v),
          mensaje: `Tiene ${palabras} palabras (unas 3 líneas o más). Se lee en diagonal: pártela en dos o deja solo lo más importante.`,
        });
      }
      const primera = n.split(" ")[0] ?? "";
      if (primera.length >= 5 && !PALABRAS_VACIAS.has(primera)) {
        const previa = aperturas.get(primera);
        const original = v.split(/\s+/)[0]!.replace(/[^\p{L}]/gu, "").toLowerCase();
        aperturas.set(primera, { veces: (previa?.veces ?? 0) + 1, original: previa?.original ?? original });
      }
    }
  }

  for (const { veces, original } of aperturas.values()) {
    if (veces >= 3) {
      observaciones.push({ mensaje: `${veces} viñetas empiezan con «${original}». Varía los verbos para que no suene a la misma frase repetida.` });
    }
  }

  const resumen =
    `${cargos.length} ${cargos.length === 1 ? "entrada" : "entradas"} · ${total} ${total === 1 ? "viñeta" : "viñetas"} · ${conCifra} con cifra`;
  return { seccion: { clave, nombre, resumen, observaciones } satisfies SeccionRevisada, total, conCifra };
}

function revisarPerfil(lineas: string[]): SeccionRevisada {
  const texto = lineas.join(" ");
  const n = normalizar(texto);
  const palabras = palabrasDe(texto);
  const observaciones: Observacion[] = [];
  if (palabras < PERFIL_CORTO) {
    observaciones.push({ mensaje: `Tiene ${palabras} palabras: es muy corto. Di quién eres, en qué eres bueno y una prueba concreta (un producto, una cifra).` });
  } else if (palabras > PERFIL_LARGO) {
    observaciones.push({ mensaje: `Tiene ${palabras} palabras. Lo ideal son 3 o 4 líneas; el resto ya está en la experiencia.` });
  }
  const comunes = LUGARES_COMUNES.filter((p) => p.patron.test(n)).map((p) => p.texto);
  if (comunes.length > 0) {
    observaciones.push({
      mensaje:
        `Usa palabras que dicen todos los perfiles (${comunes.slice(0, 3).map((c) => `«${c}»`).join(", ")}). ` +
        "Cámbialas por algo que solo tú puedas decir: qué construiste y qué resultado tuvo.",
    });
  }
  return { clave: "perfil", nombre: "Perfil", resumen: `${palabras} palabras`, observaciones };
}

function revisarHabilidades(lineas: string[]): SeccionRevisada {
  const terminos = lineas
    .join(",")
    .split(/[,;·|•]/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && t.length <= 40);
  const vistos = new Map<string, string>();
  const repetidos: string[] = [];
  for (const t of terminos) {
    const clave = normalizar(t);
    if (vistos.has(clave)) repetidos.push(t);
    else vistos.set(clave, t);
  }
  const observaciones: Observacion[] = [];
  if (terminos.length < HABILIDADES_POCAS) {
    observaciones.push({ mensaje: `Solo reconocí ${terminos.length} términos. Los ATS buscan palabras clave: agrega las tecnologías y herramientas que de verdad usas.` });
  } else if (terminos.length > HABILIDADES_MUCHAS) {
    observaciones.push({
      mensaje: `Son unos ${terminos.length} términos. Una lista tan larga pierde fuerza: pon primero lo que piden las ofertas a las que aplicas.`,
    });
  }
  if (repetidos.length > 0) {
    observaciones.push({ mensaje: `Repetidos: ${[...new Set(repetidos)].slice(0, 5).map((r) => `«${r}»`).join(", ")}. Déjalos una sola vez.` });
  }
  return { clave: "habilidades", nombre: "Habilidades", resumen: `${terminos.length} términos`, observaciones };
}

function revisarFormacion(lineas: string[]): SeccionRevisada {
  const observaciones: Observacion[] = [];
  if (lineas.length > 0 && !lineas.some((l) => /(?:19|20)\d{2}|en curso|cursando/i.test(l))) {
    observaciones.push({ mensaje: "No encontré ningún año. Pon el año de cada estudio, o «en curso»." });
  }
  return { clave: "formacion", nombre: "Formación", resumen: `${lineas.length} ${lineas.length === 1 ? "línea" : "líneas"}`, observaciones };
}

function revisarIdiomas(texto: string): Observacion[] {
  const sinNivel: string[] = [];
  for (const m of texto.matchAll(new RegExp(`(?<![\\p{L}])(${IDIOMAS})(?![\\p{L}])`, "giu"))) {
    const despues = texto.slice(m.index + m[0].length, m.index + m[0].length + 28);
    if (!new RegExp(`(?<![\\p{L}\\d])(${NIVEL})(?![\\p{L}\\d])`, "iu").test(despues.split(/[·,;\n]/)[0] ?? "")) sinNivel.push(m[0]);
  }
  return sinNivel.map((idioma) => ({
    mensaje: `«${idioma}» no trae nivel. Pon el real (básico, intermedio, B1…): es mejor que una sorpresa en la entrevista.`,
  }));
}

export function revisarContenido(texto: string): Contenido {
  const { secciones } = revisarLegibilidad(texto);
  const salida: SeccionRevisada[] = [];
  let vinetas = 0;
  let conCifra = 0;

  for (const s of secciones) {
    // Un título con letras separadas ya salió como problema en la prueba de legibilidad; sus líneas no son confiables.
    if (!s.legible) continue;
    if (s.clave === "perfil") salida.push(revisarPerfil(s.lineas));
    else if (s.clave === "experiencia" || s.clave === "proyectos") {
      const r = revisarCargos(s.clave, s.nombre, s.lineas);
      salida.push(r.seccion);
      vinetas += r.total;
      conCifra += r.conCifra;
    } else if (s.clave === "habilidades") salida.push(revisarHabilidades(s.lineas));
    else if (s.clave === "formacion") salida.push(revisarFormacion(s.lineas));
  }

  const idiomas = revisarIdiomas(texto);
  if (idiomas.length > 0) salida.push({ clave: "idiomas", nombre: "Idiomas", resumen: "", observaciones: idiomas });

  return { secciones: salida, vinetas, conCifra };
}
