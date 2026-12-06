import { normalizar } from "./hojaDeVida.js";

/**
 * Prueba de legibilidad: ¿qué saca un lector automático (como el de un ATS) del texto de tu hoja de vida?
 * No usa IA ni juzga la calidad del contenido: solo revisa que los datos se puedan extraer y reconocer.
 * Es aproximada: cada ATS usa su propio lector de PDF y este usa el del proyecto (pdf-parse).
 */

export type Nivel = "problema" | "aviso";

export interface Hallazgo {
  nivel: Nivel;
  mensaje: string;
}

export type ClaveSeccion = "perfil" | "experiencia" | "formacion" | "habilidades" | "idiomas" | "proyectos" | "certificaciones";

export interface Seccion {
  clave: ClaveSeccion;
  nombre: string;
  /** El encabezado tal como salió del PDF. */
  encabezado: string;
  /** Líneas de contenido entre este encabezado y el siguiente. */
  lineas: string[];
  /** false si el encabezado salió con las letras separadas ("E X P E R I E N C I A"). */
  legible: boolean;
}

export interface Legibilidad {
  palabras: number;
  correo?: string;
  telefono?: string;
  enlaces: string[];
  secciones: Seccion[];
  rangosDeFechas: number;
  hallazgos: Hallazgo[];
}

const SECCIONES: Record<ClaveSeccion, { nombre: string; alias: string[] }> = {
  perfil: {
    nombre: "Perfil",
    alias: ["perfil", "perfil profesional", "resumen", "resumen profesional", "sobre mi", "acerca de mi", "objetivo", "objetivo profesional", "summary", "profile", "about me"],
  },
  experiencia: {
    nombre: "Experiencia",
    alias: ["experiencia", "experiencia laboral", "experiencia profesional", "historial laboral", "trayectoria", "trayectoria profesional", "experience", "work experience", "professional experience", "employment history"],
  },
  formacion: {
    nombre: "Formación",
    alias: ["formacion", "formacion academica", "educacion", "estudios", "education"],
  },
  habilidades: {
    nombre: "Habilidades",
    alias: ["habilidades", "habilidades tecnicas", "competencias", "conocimientos", "tecnologias", "stack", "stack tecnologico", "skills", "technical skills"],
  },
  idiomas: { nombre: "Idiomas", alias: ["idiomas", "languages"] },
  proyectos: { nombre: "Proyectos", alias: ["proyectos", "proyectos personales", "portafolio", "projects"] },
  certificaciones: {
    nombre: "Certificaciones",
    alias: ["certificaciones", "certificados", "cursos", "cursos y certificaciones", "certifications", "courses"],
  },
};

/** Secciones que un ATS espera encontrar en casi cualquier hoja de vida. */
const OBLIGATORIAS: ClaveSeccion[] = ["experiencia", "formacion", "habilidades"];

const sinEspacios = (s: string) => s.replace(/\s+/g, "");

/** Una línea con al menos 4 letras sueltas seguidas: "E X P E R I E N C I A", "L A U R A". */
const LETRAS_SEPARADAS = /(?:^|\s)(?:\p{L}\s+){3,}\p{L}(?=\s|$)/u;

function claveDeEncabezado(linea: string): { clave: ClaveSeccion; legible: boolean } | undefined {
  const n = normalizar(linea);
  if (!n || n.split(" ").length > 5) {
    // Puede ser un encabezado con las letras separadas: tiene muchas "palabras" de una letra.
    if (!LETRAS_SEPARADAS.test(linea)) return undefined;
  }
  const esMayusculas = /\p{L}/u.test(linea) && linea === linea.toUpperCase();
  for (const [clave, { alias }] of Object.entries(SECCIONES) as [ClaveSeccion, { alias: string[] }][]) {
    for (const a of alias) {
      if (n === a) return { clave, legible: true };
      // "EXPERIENCIA LABORAL Y PROYECTOS": en mayúsculas y empieza por el alias. Exigir mayúsculas evita
      // confundir con una frase como "Experiencia en React".
      if (esMayusculas && n.startsWith(`${a} `) && n.split(" ").length <= 5) return { clave, legible: true };
      if (LETRAS_SEPARADAS.test(linea) && sinEspacios(n) === sinEspacios(a)) return { clave, legible: false };
    }
  }
  return undefined;
}

const CORREO = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
// Sin saltos de línea: un teléfono al final de una línea no se pega con un año de la siguiente.
const TELEFONO = /\+?\d[\d \t().-]{5,}\d/g;
// \p{L}: las URL de LinkedIn pueden llevar tildes ("jonathan-mena-ríos").
const ENLACE = /(?:https?:\/\/)?(?:www\.)?(?:linkedin\.com|github\.com|gitlab\.com)\/[\p{L}\p{N}_\-./%]+|https?:\/\/[^\s)]+/giu;

function buscarTelefono(texto: string): string | undefined {
  for (const m of texto.match(TELEFONO) ?? []) {
    const grupos = m.match(/\d+/g) ?? [];
    const digitos = grupos.join("").length;
    if (digitos < 7 || digitos > 15) continue;
    // "2021 - 2023" o "03/2024" no son teléfonos.
    if (grupos.every((g) => /^(19|20)\d{2}$/.test(g) || g.length <= 2)) continue;
    return m.trim();
  }
  return undefined;
}

export const MESES =
  "ene(?:ro)?|feb(?:rero)?|mar(?:zo)?|abr(?:il)?|may(?:o)?|jun(?:io)?|jul(?:io)?|ago(?:sto)?|sep(?:t(?:iembre)?)?|set(?:iembre)?|oct(?:ubre)?|nov(?:iembre)?|dic(?:iembre)?" +
  "|jan(?:uary)?|february|march|apr(?:il)?|june|july|aug(?:ust)?|september|october|november|dec(?:ember)?";
const FECHA = `(?:(?:${MESES})\\.?\\s+(?:de\\s+)?)?(?:19|20)\\d{2}|\\d{1,2}\\/(?:19|20)\\d{2}`;
const RANGO = new RegExp(
  `(?<![\\p{L}\\d])(?:${FECHA})\\s*(?:[-–—]|\\ba\\b|\\bal\\b|\\bhasta\\b|\\bto\\b)\\s*(?:${FECHA}|actualidad|actual|presente|hoy|la fecha|present|current|now)`,
  "giu",
);

/** Palabras pegadas: "DesarrolladoraFrontendReact" o un bloque de 25 letras sin espacios. */
function palabrasPegadas(texto: string): string[] {
  return texto
    .split(/\s+/)
    .map((t) => t.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ""))
    .filter((t) => !/[@/.:]/.test(t))
    .filter((t) => /^\p{L}{25,}$/u.test(t) || (t.length >= 15 && (t.match(/\p{Ll}\p{Lu}/gu) ?? []).length >= 2));
}

const ejemplos = (lista: string[], max = 3) =>
  [...new Set(lista.map((e) => e.replace(/\s+/g, " ")))]
    .slice(0, max)
    .map((e) => `«${e.length > 50 ? `${e.slice(0, 50)}…` : e}»`)
    .join(", ");

export function revisarLegibilidad(texto: string): Legibilidad {
  const lineas = texto.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const palabras = texto.split(/\s+/).filter((p) => /[\p{L}\d]/u.test(p)).length;
  const hallazgos: Hallazgo[] = [];
  const resultado: Legibilidad = { palabras, enlaces: [], secciones: [], rangosDeFechas: 0, hallazgos };

  const caracteres = sinEspacios(texto).length;
  if (caracteres < 200) {
    hallazgos.push({
      nivel: "problema",
      mensaje:
        `Casi no salió texto del archivo (${caracteres} caracteres). Si tu hoja de vida es una imagen, una foto o un ` +
        "escaneo, un ATS no puede leerla. Expórtala como PDF desde Word, Google Docs o Canva, sin convertirla en imagen.",
    });
    return resultado;
  }

  // Datos de contacto
  resultado.correo = texto.match(CORREO)?.[0];
  resultado.telefono = buscarTelefono(texto);
  resultado.enlaces = [...new Set(texto.match(ENLACE) ?? [])];
  if (!resultado.correo) {
    hallazgos.push({
      nivel: "problema",
      mensaje: "No encontré un correo. Escríbelo como texto (no como ícono ni imagen) para que el ATS pueda leerlo.",
    });
  } else {
    // Un cuadro de texto de Word sale al final del texto aunque se vea arriba (comprobado con un PDF exportado de Word).
    const posicion = lineas.findIndex((l) => l.includes(resultado.correo!));
    if (lineas.length >= 10 && posicion >= lineas.length / 2) {
      hallazgos.push({
        nivel: "aviso",
        mensaje:
          "Tu correo sale al final del texto extraído, no arriba con tu nombre. Suele pasar cuando el contacto está en un " +
          "cuadro de texto o en el pie de página: algunos ATS no los leen o no los asocian contigo. Pon el contacto como " +
          "texto normal, debajo de tu nombre.",
      });
    }
  }
  if (!resultado.telefono) {
    hallazgos.push({ nivel: "aviso", mensaje: "No encontré un teléfono. Si lo incluiste, revisa que esté como texto y no como imagen." });
  }

  // Secciones
  let actual: Seccion | undefined;
  for (const linea of lineas) {
    const encabezado = claveDeEncabezado(linea);
    if (encabezado) {
      actual = { ...encabezado, nombre: SECCIONES[encabezado.clave].nombre, encabezado: linea, lineas: [] };
      resultado.secciones.push(actual);
    } else {
      actual?.lineas.push(linea);
    }
  }

  const ilegibles = resultado.secciones.filter((s) => !s.legible);
  if (ilegibles.length > 0) {
    hallazgos.push({
      nivel: "problema",
      mensaje:
        `${ilegibles.length === 1 ? "Un encabezado sale" : `${ilegibles.length} encabezados salen`} con las letras separadas: ` +
        `${ejemplos(ilegibles.map((s) => s.encabezado))}. Un ATS lo lee como letras sueltas y no reconoce la sección. ` +
        "Quita el espaciado entre letras (letter-spacing) de los títulos.",
    });
  }
  const otrasSeparadas = lineas.filter((l) => LETRAS_SEPARADAS.test(l) && !claveDeEncabezado(l));
  if (otrasSeparadas.length > 0) {
    hallazgos.push({
      nivel: "aviso",
      mensaje:
        `Texto con las letras separadas: ${ejemplos(otrasSeparadas)}. Un ATS no encuentra esas palabras al buscarlas ` +
        "(si es tu nombre, puede no reconocerlo). Quita el espaciado entre letras.",
    });
  }

  const encontradas = new Set(resultado.secciones.map((s) => s.clave));
  for (const clave of OBLIGATORIAS) {
    if (!encontradas.has(clave)) {
      const { nombre, alias } = SECCIONES[clave];
      hallazgos.push({
        nivel: "aviso",
        mensaje:
          `No encontré un encabezado de ${nombre}. Los ATS buscan títulos estándar, por ejemplo ` +
          `${alias.slice(0, 3).map((a) => `«${a}»`).join(", ")}. Ponlo en su propia línea.`,
      });
    }
  }

  const vacias = resultado.secciones.filter((s) => s.legible && s.lineas.length === 0);
  if (vacias.length > 0) {
    hallazgos.push({
      nivel: "aviso",
      mensaje:
        `${vacias.map((s) => s.nombre).join(", ")}: el encabezado sale sin contenido debajo. Suele pasar con tablas o ` +
        "diseños a varias columnas, donde el texto se extrae en otro orden. Mira el texto completo con --texto.",
    });
  }

  // Fechas
  resultado.rangosDeFechas = texto.match(RANGO)?.length ?? 0;
  const experiencia = resultado.secciones.find((s) => s.clave === "experiencia");
  if (experiencia && experiencia.lineas.length > 0 && !experiencia.lineas.some((l) => /(?:19|20)\d{2}/.test(l))) {
    hallazgos.push({
      nivel: "aviso",
      mensaje:
        "Tu sección de Experiencia no tiene fechas que se puedan leer. Pon mes y año de inicio y fin en cada cargo, " +
        "por ejemplo «mar. 2024 – actualidad».",
    });
  }

  // Texto dañado al extraer
  const raros = texto.match(/[�-]/g) ?? [];
  if (raros.length > 0) {
    hallazgos.push({
      nivel: "aviso",
      mensaje:
        `${raros.length} carácter(es) que no se pueden leer, casi siempre íconos de una fuente especial (teléfono, ` +
        "correo, ubicación). El ATS los ve como basura: deja el dato en texto al lado del ícono.",
    });
  }
  const ligaduras = texto.match(/\S*[ﬀ-ﬆ]\S*/g) ?? [];
  if (ligaduras.length > 0) {
    hallazgos.push({
      nivel: "aviso",
      mensaje:
        `Letras unidas en un solo carácter (ligaduras): ${ejemplos(ligaduras)}. Un ATS que busque esa palabra puede no ` +
        "encontrarla. Cambia la fuente o desactiva las ligaduras al exportar.",
    });
  }
  const pegadas = palabrasPegadas(texto);
  if (pegadas.length > 0) {
    hallazgos.push({
      nivel: "aviso",
      mensaje:
        `Palabras pegadas, sin espacio: ${ejemplos(pegadas)}. Un ATS no encuentra cada palabra por separado. ` +
        "Suele pasar con cuadros de texto o columnas.",
    });
  }

  if (palabras < 120) {
    hallazgos.push({
      nivel: "aviso",
      mensaje: `Solo salieron ${palabras} palabras. Si tu hoja de vida tiene más texto, parte puede estar como imagen.`,
    });
  }

  return resultado;
}

/** Resumen de una línea para el encabezado del reporte. */
export function veredicto(r: Legibilidad): string {
  if (r.hallazgos.some((h) => h.nivel === "problema")) return "✘ Un ATS tendría problemas para leer tu hoja de vida.";
  if (r.hallazgos.length > 0) return "~ Se lee, con detalles por revisar.";
  return "✔ Se lee bien: se reconocen el contacto, las secciones y las fechas.";
}
