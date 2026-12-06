import { writeFile } from "node:fs/promises";
import { adaptacionEnMarkdown, adaptarHojaDeVida } from "./adaptar.js";
import { leerDocumento } from "./documentos.js";

/**
 * Adapta tu hoja de vida a una oferta sin IA y sin escribir nada nuevo: sube primero lo que se parece a la
 * oferta y marca lo que pide y no tienes. Todo el texto sale de tu hoja de vida. No envía nada.
 *
 * Uso: npm run adaptar-cv -- mi-hoja-de-vida.pdf oferta.txt [--guardar salidas/cv-adaptada.md]
 */
const argumentos = process.argv.slice(2);
const i = argumentos.indexOf("--guardar");
const destino = i === -1 ? undefined : argumentos[i + 1];
if (i !== -1 && !destino) {
  console.error("Después de --guardar va la ruta del archivo: --guardar salidas/cv-adaptada.md");
  process.exit(1);
}
const [rutaHojaDeVida, rutaOferta] = argumentos.filter((a, j) => !a.startsWith("--") && (i === -1 || j !== i + 1));
if (!rutaHojaDeVida || !rutaOferta) {
  console.error("Uso: npm run adaptar-cv -- mi-hoja-de-vida.pdf oferta.txt [--guardar salidas/cv-adaptada.md]");
  process.exit(1);
}

let hojaDeVida: string;
let oferta: string;
try {
  [hojaDeVida, oferta] = await Promise.all([leerDocumento(rutaHojaDeVida), leerDocumento(rutaOferta)]);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

const adaptacion = adaptarHojaDeVida(hojaDeVida, oferta);
if (adaptacion.perfil.length + adaptacion.experiencia.length + adaptacion.proyectos.length === 0) {
  console.error(
    "No reconocí ninguna sección (Perfil, Experiencia, Proyectos…) en la hoja de vida. " +
      `Corre primero \`npm run legibilidad -- ${rutaHojaDeVida}\` para ver qué sale del archivo.`,
  );
  process.exit(1);
}

const titulo = oferta.split(/\r?\n/).find((l) => l.trim())?.trim() ?? rutaOferta;
const markdown = adaptacionEnMarkdown(adaptacion, titulo);
if (destino) {
  await writeFile(destino, markdown);
  console.log(`✔ Hoja de vida adaptada guardada en ${destino}`);
  console.log(`  Pide: ${adaptacion.pide.join(", ") || "(ninguna tecnología reconocida)"}`);
  if (adaptacion.teFalta.length > 0) console.log(`  No lo tienes (no lo afirmes): ${adaptacion.teFalta.join(", ")}`);
} else {
  console.log(markdown);
}
console.error(
  "Solo reordena lo que tu hoja de vida ya dice; no agrega nada. Reconoce las tecnologías del diccionario del proyecto, " +
    "no sinónimos ni funciones. Revísala antes de usarla.",
);
