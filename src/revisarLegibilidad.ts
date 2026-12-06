import { leerDocumento } from "./documentos.js";
import { revisarLegibilidad, veredicto } from "./legibilidad.js";

/**
 * Prueba de legibilidad de la hoja de vida: qué saca un lector automático (como el de un ATS) del PDF.
 * No usa IA ni gasta créditos, y no guarda nada.
 *
 * Uso: npm run legibilidad -- mi-hoja-de-vida.pdf [--texto]
 *   --texto  muestra además el texto tal como salió del PDF
 * Sale con código 1 si hay problemas, para que el jefe del equipo lo pueda usar antes de postular.
 */
const args = process.argv.slice(2);
const [ruta] = args.filter((a) => !a.startsWith("--"));
if (!ruta) {
  console.error("Uso: npm run legibilidad -- mi-hoja-de-vida.pdf [--texto]");
  process.exit(1);
}

let texto: string;
try {
  texto = await leerDocumento(ruta);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

const r = revisarLegibilidad(texto);

console.log(`Legibilidad de ${ruta}\n${veredicto(r)}\n`);
if (!/\.pdf$/i.test(ruta)) {
  console.log("Ojo: revisaste un archivo de texto. La prueba sirve de verdad sobre el PDF que vas a enviar.\n");
}

console.log("Lo que se reconoció:");
console.log(`  Correo:    ${r.correo ?? "—"}`);
console.log(`  Teléfono:  ${r.telefono ?? "—"}`);
if (r.enlaces.length > 0) console.log(`  Enlaces:   ${r.enlaces.join(", ")}`);
console.log(
  `  Secciones: ${r.secciones.length > 0 ? r.secciones.map((s) => `${s.nombre} (${s.lineas.length}${s.legible ? "" : ", ilegible"})`).join(", ") : "—"}`,
);
console.log(`  Fechas:    ${r.rangosDeFechas} periodo(s) tipo «mar. 2024 – actualidad»`);
console.log(`  Palabras:  ${r.palabras}`);

const problemas = r.hallazgos.filter((h) => h.nivel === "problema");
const avisos = r.hallazgos.filter((h) => h.nivel === "aviso");
if (problemas.length > 0) {
  console.log("\nProblemas (arréglalos antes de postular):");
  for (const h of problemas) console.log(`  ✘ ${h.mensaje}`);
}
if (avisos.length > 0) {
  console.log("\nPara revisar:");
  for (const h of avisos) console.log(`  ~ ${h.mensaje}`);
}

console.log(
  "\nEs una revisión aproximada: cada ATS usa su propio lector de PDF. Revisa la legibilidad, no la calidad del contenido " +
    "ni el encaje con una oferta.",
);

if (args.includes("--texto")) {
  console.log(`\n--- Texto extraído ---\n${texto}`);
}

process.exit(problemas.length > 0 ? 1 : 0);
