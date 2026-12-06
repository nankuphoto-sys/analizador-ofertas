import { leerDocumento } from "./documentos.js";
import { revisarContenido } from "./contenido.js";

/**
 * Revisa cómo está contada tu hoja de vida, sección por sección. No usa IA, no gasta créditos y no guarda nada.
 * Complementa a `npm run legibilidad` (que mira si un ATS la lee) mirando lo que verá un reclutador.
 *
 * Uso: npm run revisar-contenido -- mi-hoja-de-vida.pdf
 */
const [ruta] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!ruta) {
  console.error("Uso: npm run revisar-contenido -- mi-hoja-de-vida.pdf");
  process.exit(1);
}

let texto: string;
try {
  texto = await leerDocumento(ruta);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

const r = revisarContenido(texto);
if (r.secciones.length === 0) {
  console.error(
    "No reconocí ninguna sección (Perfil, Experiencia, Habilidades…). Corre primero `npm run legibilidad -- " +
      `${ruta}` +
      "` para ver qué sale del archivo.",
  );
  process.exit(1);
}

const total = r.secciones.reduce((n, s) => n + s.observaciones.length, 0);
console.log(`Contenido de ${ruta}`);
console.log(
  total === 0
    ? "✔ No encontré nada que señalar."
    : `~ ${total} ${total === 1 ? "señal" : "señales"} para pulir. No es una nota ni juzga si lo que dice es verdad.`,
);
if (r.vinetas > 0) console.log(`  ${r.conCifra} de ${r.vinetas} viñetas de experiencia y proyectos traen una cifra.`);

for (const s of r.secciones) {
  console.log(`\n${s.nombre}${s.resumen ? ` (${s.resumen})` : ""}`);
  if (s.observaciones.length === 0) {
    console.log("  ✔ Sin observaciones.");
    continue;
  }
  let cargo: string | undefined = "";
  for (const o of s.observaciones) {
    if (o.cargo !== cargo) {
      cargo = o.cargo;
      if (cargo) console.log(`  ${cargo}`);
    }
    const sangria = o.cargo ? "    " : "  ";
    console.log(`${sangria}~ ${o.cita ? `${o.cita}: ` : ""}${o.mensaje}`);
  }
}

console.log(
  "\nRegla: no inventes cifras ni logros. Si no tienes el número, cuenta el resultado con palabras. " +
    "Es una revisión por reglas: al separar las viñetas desde el PDF puede equivocarse, así que léela con criterio.",
);
