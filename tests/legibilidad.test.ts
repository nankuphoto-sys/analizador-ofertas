import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { leerDocumento } from "../src/documentos.js";
import { revisarLegibilidad, veredicto } from "../src/legibilidad.js";

/** Hoja de vida mínima que se lee bien; cada prueba le cambia una cosa. Persona ficticia. */
const BASE = `Laura Gómez Ruiz
Desarrolladora Frontend · React · TypeScript
Medellín, Colombia · laura.gomez.dev@example.com · +57 300 123 4567
linkedin.com/in/laura-gomez-dev
PERFIL
Desarrolladora frontend con experiencia construyendo tiendas en línea con React y TypeScript.
EXPERIENCIA
Desarrolladora Frontend — Tiendas Aurora · mar. 2024 – actualidad
- Construí el catálogo y el carrito de compras con React, TypeScript y Redux Toolkit.
- Reduje el tiempo de carga de la página de producto de 4,1 s a 1,8 s.
- Pruebas de componentes con Jest y React Testing Library: 140 pruebas en GitHub Actions.
Practicante de Desarrollo Web — Agencia Pixel · jul. 2023 – feb. 2024
- Sitios en WordPress y maquetación con HTML, CSS y JavaScript.
FORMACIÓN
Tecnóloga en Análisis y Desarrollo de Software, SENA (2021 – 2023)
HABILIDADES
React, TypeScript, JavaScript, Next.js, Redux Toolkit, HTML, CSS, Tailwind CSS, Jest, Git, GitHub Actions
IDIOMAS
Español nativo · Inglés intermedio (B1)
Me interesa seguir creciendo en equipos de producto que cuiden el rendimiento, la accesibilidad y las pruebas.`;

const mensajes = (texto: string) => revisarLegibilidad(texto).hallazgos.map((h) => `${h.nivel}: ${h.mensaje}`);

describe("revisarLegibilidad", () => {
  it("una hoja de vida limpia: reconoce contacto, secciones y fechas, sin hallazgos", () => {
    const r = revisarLegibilidad(BASE);
    expect(r.hallazgos).toEqual([]);
    expect(r.correo).toBe("laura.gomez.dev@example.com");
    expect(r.telefono).toBe("+57 300 123 4567");
    expect(r.enlaces).toEqual(["linkedin.com/in/laura-gomez-dev"]);
    expect(r.secciones.map((s) => s.clave)).toEqual(["perfil", "experiencia", "formacion", "habilidades", "idiomas"]);
    expect(r.secciones.find((s) => s.clave === "experiencia")?.lineas).toHaveLength(6);
    expect(r.rangosDeFechas).toBe(3);
    expect(veredicto(r)).toMatch(/^✔/);
  });

  it("la hoja de vida de ejemplo del proyecto no tiene problemas (solo le falta el teléfono)", async () => {
    const r = revisarLegibilidad(await readFile("ejemplos/hoja-de-vida-laura.txt", "utf8"));
    expect(r.hallazgos.filter((h) => h.nivel === "problema")).toEqual([]);
    expect(mensajes(await readFile("ejemplos/hoja-de-vida-laura.txt", "utf8"))).toEqual([expect.stringMatching(/^aviso: No encontré un teléfono/)]);
  });

  it("casi sin texto (PDF escaneado o imagen) es un problema y no sigue revisando", () => {
    const r = revisarLegibilidad("  \n Laura \n");
    expect(r.hallazgos).toHaveLength(1);
    expect(r.hallazgos[0]).toMatchObject({ nivel: "problema", mensaje: expect.stringMatching(/imagen.*escaneo/) });
    expect(veredicto(r)).toMatch(/^✘/);
  });

  it("sin correo es un problema; sin teléfono, un aviso", () => {
    const sinContacto = BASE.replace("laura.gomez.dev@example.com · +57 300 123 4567", "");
    expect(mensajes(sinContacto)).toEqual([
      expect.stringMatching(/^problema: No encontré un correo/),
      expect.stringMatching(/^aviso: No encontré un teléfono/),
    ]);
  });

  it("avisa cuando el correo sale al final (cuadro de texto de Word), pero no si sale arriba", () => {
    const alFinal = `${BASE.replace("Medellín, Colombia · laura.gomez.dev@example.com · +57 300 123 4567\n", "")}\nlaura.gomez.dev@example.com\n+57 300 123 4567`;
    expect(mensajes(alFinal)).toEqual([expect.stringMatching(/^aviso: Tu correo sale al final/)]);
    expect(mensajes(BASE)).toEqual([]);
  });

  it("reconoce enlaces de LinkedIn con tildes completos", () => {
    const r = revisarLegibilidad(BASE.replace("linkedin.com/in/laura-gomez-dev", "linkedin.com/in/laura-gómez-783a1841b"));
    expect(r.enlaces).toEqual(["linkedin.com/in/laura-gómez-783a1841b"]);
  });

  it("los periodos de fechas no se confunden con un teléfono, ni un teléfono se pega con el año de la línea siguiente", () => {
    const sinTelefono = BASE.replace(" · +57 300 123 4567", "");
    expect(revisarLegibilidad(sinTelefono).telefono).toBeUndefined();
    expect(revisarLegibilidad(`${BASE}\n300 123 4567\n2021 2023`).telefono).toBe("+57 300 123 4567");
  });

  it("un encabezado con las letras separadas es un problema y la sección queda marcada como ilegible", () => {
    const r = revisarLegibilidad(BASE.replace("\nEXPERIENCIA\n", "\nE X P E R I E N C I A\n"));
    const experiencia = r.secciones.find((s) => s.clave === "experiencia");
    expect(experiencia?.legible).toBe(false);
    expect(r.hallazgos).toEqual([
      { nivel: "problema", mensaje: expect.stringMatching(/letras separadas: «E X P E R I E N C I A»/) },
    ]);
  });

  it("el nombre con las letras separadas es un aviso", () => {
    expect(mensajes(BASE.replace("Laura Gómez Ruiz", "L A U R A \tG Ó M E Z"))).toEqual([
      expect.stringMatching(/^aviso: Texto con las letras separadas: «L A U R A G Ó M E Z»/),
    ]);
  });

  it("una frase que empieza como un encabezado no se toma por encabezado", () => {
    const r = revisarLegibilidad(`${BASE}\nExperiencia en React Native con Expo`);
    expect(r.secciones.filter((s) => s.clave === "experiencia")).toHaveLength(1);
  });

  it("reconoce encabezados largos en mayúsculas, con dos puntos o en inglés", () => {
    const r = revisarLegibilidad(
      BASE.replace("\nEXPERIENCIA\n", "\nEXPERIENCIA LABORAL Y PROYECTOS\n")
        .replace("\nFORMACIÓN\n", "\nEducación:\n")
        .replace("\nHABILIDADES\n", "\nTechnical Skills\n"),
    );
    expect(r.hallazgos).toEqual([]);
    expect(r.secciones.map((s) => s.clave)).toEqual(["perfil", "experiencia", "formacion", "habilidades", "idiomas"]);
  });

  it("avisa cuando falta una sección estándar", () => {
    const sinFormacion = BASE.replace("FORMACIÓN\nTecnóloga en Análisis y Desarrollo de Software, SENA (2021 – 2023)\n", "");
    expect(mensajes(sinFormacion)).toEqual([expect.stringMatching(/^aviso: No encontré un encabezado de Formación/)]);
  });

  it("avisa cuando un encabezado sale sin contenido (texto en otro orden por columnas o tablas)", () => {
    const desordenada = BASE.replace("HABILIDADES\nReact, TypeScript", "HABILIDADES\nIDIOMAS\nReact, TypeScript");
    expect(mensajes(desordenada)).toContainEqual(expect.stringMatching(/^aviso: Habilidades: el encabezado sale sin contenido/));
  });

  it("avisa cuando la experiencia no tiene fechas", () => {
    const sinFechas = BASE.replace(" · mar. 2024 – actualidad", "").replace(" · jul. 2023 – feb. 2024", "");
    expect(mensajes(sinFechas)).toEqual([expect.stringMatching(/^aviso: Tu sección de Experiencia no tiene fechas/)]);
  });

  it("reconoce periodos en varios formatos", () => {
    const r = revisarLegibilidad(`${BASE}\n03/2020 - 12/2021\nEnero de 2019 a diciembre de 2019\nJan 2018 to present`);
    expect(r.rangosDeFechas).toBe(6);
  });

  it("avisa de íconos ilegibles, ligaduras y palabras pegadas", () => {
    const dañada = BASE.replace("Medellín", "\uE0B0 Medellín")
      .replace("Reduje el tiempo", "Reduje el tiempo de certiﬁcación y")
      .replace("PERFIL\n", "PERFIL\nDesarrolladoraFrontendReactTypeScript\n");
    expect(mensajes(dañada)).toEqual([
      expect.stringMatching(/^aviso: 1 carácter\(es\) que no se pueden leer/),
      expect.stringMatching(/^aviso: Letras unidas .*«certiﬁcación»/),
      expect.stringMatching(/^aviso: Palabras pegadas, sin espacio: «DesarrolladoraFrontendReactTypeScript»/),
    ]);
  });

  it("no toma por pegadas palabras normales con mayúsculas internas ni enlaces", () => {
    expect(mensajes(`${BASE}\nTypeScript JavaScript GitHub LinkedIn https://github.com/LauraGomezDesarrolladoraFrontend`)).toEqual([]);
  });
});

describe("legibilidad de un PDF real", () => {
  it("con letter-spacing, el extractor saca «E X P E R I E N C I A» y la prueba lo detecta", async () => {
    // Generado con Chrome desde HTML con letter-spacing en el nombre y el título de Experiencia. Persona ficticia.
    const texto = await leerDocumento("tests/fixtures/hoja-letras-separadas.pdf");
    expect(texto).toContain("E X P E R I E N C I A");
    const r = revisarLegibilidad(texto);
    expect(r.correo).toBe("laura@example.com");
    expect(r.secciones.find((s) => s.clave === "experiencia")?.legible).toBe(false);
    expect(veredicto(r)).toMatch(/^✘/);
  });
});
