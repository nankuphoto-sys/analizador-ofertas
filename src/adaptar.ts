import { cargosDe, vinetasDe } from "./contenido.js";
import { revisarLegibilidad } from "./legibilidad.js";
import { stackDe, tecnologiasEn } from "./prefiltro.js";

/**
 * Hoja de vida adaptada a una oferta, sin IA y sin escribir una palabra nueva.
 *
 * Solo SELECCIONA y REORDENA lo que la hoja de vida ya dice: dentro de cada cargo sube primero las viñetas que
 * hablan de lo que pide la oferta, ordena los proyectos por cuánto se parecen a ella y pone primero las
 * habilidades que la oferta nombra. Cada línea de la salida sale copiada de tu hoja de vida, así que no puede
 * afirmar nada que ella no pruebe (docs/regla-no-inventar.md). La Experiencia conserva su orden cronológico.
 *
 * Lo que sí requiere redactar (un perfil escrito para la oferta) lo hace `preparador-postulacion`, con cada
 * afirmación citada entre [[ ]] y comprobada con `npm run verificar-carta`.
 *
 * Límite: solo reconoce las tecnologías del diccionario de src/prefiltro.ts. No entiende sinónimos ni funciones
 * («liderar», «atención al cliente»): para eso está el análisis de la oferta.
 */

export interface VinetaAdaptada {
  texto: string;
  /** Tecnologías de la oferta que esta viñeta nombra. */
  coincide: string[];
}

export interface EntradaAdaptada {
  titulo: string;
  /** Tecnologías de la oferta que nombra la entrada (título y viñetas). */
  coincide: string[];
  vinetas: VinetaAdaptada[];
}

export interface Adaptacion {
  /** Lo que pide la oferta (del diccionario). */
  pide: string[];
  /** Lo que pide y tu hoja de vida tiene (contando lo que una tecnología implica: Next.js ⇒ React). */
  tienes: string[];
  /** Lo que pide y tu hoja de vida no menciona: no se afirma. */
  teFalta: string[];
  /** Tu perfil, tal cual. */
  perfil: string[];
  /** Tecnologías que tienes y la oferta pide, pero tu perfil no nombra: para que decidas si las nombras. */
  fueraDelPerfil: string[];
  experiencia: EntradaAdaptada[];
  proyectos: EntradaAdaptada[];
  /** Términos de Habilidades que la oferta nombra, y el resto, cada uno tal como está escrito. */
  habilidadesPrimero: string[];
  habilidadesResto: string[];
}

const interseccion = (a: string[], b: Set<string>) => a.filter((x) => b.has(x));

/** Los términos de la sección Habilidades, sin las etiquetas («Lenguajes: …»), tal como están escritos. */
function terminosDeHabilidades(lineas: string[]): string[] {
  const vistos = new Set<string>();
  const terminos: string[] = [];
  for (const linea of lineas) {
    const sinEtiqueta = linea.replace(/^[^:,·;|]{1,40}:\s*/, "");
    for (const t of sinEtiqueta.split(/[,;·|•]/)) {
      const limpio = t.trim();
      if (limpio && !vistos.has(limpio.toLowerCase())) {
        vistos.add(limpio.toLowerCase());
        terminos.push(limpio);
      }
    }
  }
  return terminos;
}

function adaptarEntradas(lineas: string[], titulo: string, pidenLaOferta: Set<string>, ordenar: boolean): EntradaAdaptada[] {
  const entradas = cargosDe(lineas, titulo).map((c) => {
    const vinetas = vinetasDe(c.cuerpo).map((texto, i) => ({
      texto,
      coincide: interseccion(tecnologiasEn(texto), pidenLaOferta),
      i,
    }));
    // Primero las viñetas que hablan de la oferta; entre iguales, el orden que ya tenían.
    vinetas.sort((a, b) => b.coincide.length - a.coincide.length || a.i - b.i);
    const coincide = [...new Set([...interseccion(tecnologiasEn(c.titulo), pidenLaOferta), ...vinetas.flatMap((v) => v.coincide)])];
    return { titulo: c.titulo, coincide, vinetas: vinetas.map(({ texto, coincide }) => ({ texto, coincide })) };
  });
  if (!ordenar) return entradas;
  return entradas
    .map((e, i) => ({ e, i }))
    .sort((a, b) => b.e.coincide.length - a.e.coincide.length || a.i - b.i)
    .map(({ e }) => e);
}

export function adaptarHojaDeVida(hojaDeVida: string, oferta: string): Adaptacion {
  const pide = tecnologiasEn(oferta);
  const suyas = stackDe(hojaDeVida);
  const tienes = pide.filter((t) => suyas.has(t));
  const teFalta = pide.filter((t) => !suyas.has(t));
  const pidenLaOferta = new Set(pide);

  const secciones = revisarLegibilidad(hojaDeVida).secciones.filter((s) => s.legible);
  const lineasDe = (clave: string) => secciones.find((s) => s.clave === clave)?.lineas ?? [];

  const perfil = lineasDe("perfil");
  const enElPerfil = stackDe(perfil.join("\n"));
  const fueraDelPerfil = tienes.filter((t) => !enElPerfil.has(t));

  const terminos = terminosDeHabilidades(lineasDe("habilidades"));
  const habilidadesPrimero = terminos.filter((t) => interseccion(tecnologiasEn(t), pidenLaOferta).length > 0);
  const habilidadesResto = terminos.filter((t) => !habilidadesPrimero.includes(t));

  return {
    pide,
    tienes,
    teFalta,
    perfil,
    fueraDelPerfil,
    experiencia: adaptarEntradas(lineasDe("experiencia"), "Experiencia", pidenLaOferta, false),
    proyectos: adaptarEntradas(lineasDe("proyectos"), "Proyectos", pidenLaOferta, true),
    habilidadesPrimero,
    habilidadesResto,
  };
}

/** La hoja de vida adaptada, en Markdown, para leerla o pegarla. Todo el texto sale de la hoja de vida. */
export function adaptacionEnMarkdown(a: Adaptacion, tituloOferta: string): string {
  const salida: string[] = [`# Hoja de vida adaptada a: ${tituloOferta}`, ""];
  if (a.pide.length === 0) {
    salida.push("_No reconocí ninguna tecnología en la oferta, así que no hay nada que reordenar._", "");
  } else {
    salida.push(`- **Pide:** ${a.pide.join(", ")}`);
    salida.push(`- **Tu hoja de vida lo tiene:** ${a.tienes.join(", ") || "nada de eso"}`);
    if (a.teFalta.length > 0) salida.push(`- **No lo tienes (no lo afirmes):** ${a.teFalta.join(", ")}`);
    salida.push("");
  }

  if (a.perfil.length > 0) {
    salida.push("## Perfil", "", a.perfil.join(" "), "");
    if (a.fueraDelPerfil.length > 0) {
      salida.push(`> La oferta pide ${a.fueraDelPerfil.join(", ")} y tu perfil no lo nombra, aunque tu hoja de vida sí lo tiene. Si quieres nombrarlo, hazlo con lo que ya dice tu hoja de vida.`, "");
    }
  }

  const entradas = (nombre: string, lista: EntradaAdaptada[], aviso?: string) => {
    if (lista.length === 0) return;
    salida.push(`## ${nombre}`, "");
    if (aviso) salida.push(`_${aviso}_`, "");
    for (const e of lista) {
      // Si la sección no separa cargos, el título es el de la sección y repetirlo no dice nada.
      if (e.titulo !== nombre) salida.push(`### ${e.titulo}${e.coincide.length > 0 ? `  · ${e.coincide.join(", ")}` : ""}`, "");
      for (const v of e.vinetas) salida.push(`- ${v.texto}`);
      salida.push("");
    }
  };
  entradas("Experiencia", a.experiencia, "Orden cronológico original; dentro de cada cargo, primero lo que se parece a la oferta.");
  entradas("Proyectos", a.proyectos, "Primero los que más se parecen a la oferta. Los que no tienen nada en común puedes quitarlos.");

  if (a.habilidadesPrimero.length + a.habilidadesResto.length > 0) {
    salida.push("## Habilidades", "");
    if (a.habilidadesPrimero.length > 0) salida.push(`**Las que pide la oferta:** ${a.habilidadesPrimero.join(", ")}`, "");
    if (a.habilidadesResto.length > 0) salida.push(`**Además:** ${a.habilidadesResto.join(", ")}`, "");
  }
  return salida.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}
