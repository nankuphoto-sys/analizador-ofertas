import { describe, expect, it } from "vitest";
import { MAX_PALABRAS_VINETA, revisarContenido, tieneCifra, vinetasDe } from "../src/contenido.js";

/**
 * Hoja de vida ficticia con la forma que deja el extractor de PDF: sin puntos de lista, con las líneas partidas
 * donde acaba el ancho de la página y una línea de contexto debajo de cada título.
 */
const BASE = `Laura Gómez Ruiz
Desarrolladora Frontend · React · TypeScript
Medellín, Colombia · laura.gomez.dev@example.com · +57 300 123 4567
PERFIL
Desarrolladora frontend que construye tiendas en línea con React y TypeScript. Bajó el tiempo de carga de la página de
producto de 4,1 s a 1,8 s en Tiendas Aurora y mantiene 140 pruebas de componentes que corren en cada cambio.
EXPERIENCIA
Desarrolladora Frontend — Tiendas Aurora jul. 2024 – actualidad
Comercio electrónico · tiendasaurora.example.com
Construí el catálogo y el carrito de compras con React, TypeScript y Redux
Toolkit para más de 2.000 pedidos al mes.
Reduje el tiempo de carga de la página de producto de 4,1 s a 1,8 s.
Practicante de Desarrollo Web — Agencia Pixel jul. 2023 – feb. 2024
Armé 12 sitios en WordPress con HTML, CSS y JavaScript.
Integré pagos con Mercado Pago en 3 tiendas.
HABILIDADES
React, TypeScript, JavaScript, Next.js, Redux Toolkit, HTML, CSS
FORMACIÓN
Tecnóloga en Análisis y Desarrollo de Software, SENA (2021 – 2023)
IDIOMAS
Español nativo · Inglés intermedio (B1)`;

const observaciones = (texto: string) => revisarContenido(texto).secciones.flatMap((s) => s.observaciones);
const mensajes = (texto: string) => observaciones(texto).map((o) => o.mensaje);
const seccion = (texto: string, clave: string) => revisarContenido(texto).secciones.find((s) => s.clave === clave);

describe("revisarContenido", () => {
  it("una hoja bien contada no tiene observaciones, y cuenta cargos, viñetas y cifras", () => {
    const r = revisarContenido(BASE);
    expect(r.secciones.flatMap((s) => s.observaciones)).toEqual([]);
    expect(seccion(BASE, "experiencia")?.resumen).toBe("2 entradas · 4 viñetas · 4 con cifra");
    expect(r.vinetas).toBe(4);
    expect(r.conCifra).toBe(4);
  });

  it("reconstruye las viñetas de un PDF: junta las líneas partidas y deja fuera la línea de contexto", () => {
    expect(
      vinetasDe([
        "SaaS de agenda · plataforma-agenda.blog",
        "Plataforma multi-tenant con permisos por sede: Next.js",
        "(App Router), TypeScript, PostgreSQL y Prisma (54 modelos).",
        "Pagos con Wompi confirmados por webhook con firma verificada.",
        "Demo: github.com/nankuphoto-sys/bot-whatsapp",
        "Orbe, un globo 3D con datos en vivo.",
      ]),
    ).toEqual([
      "Plataforma multi-tenant con permisos por sede: Next.js (App Router), TypeScript, PostgreSQL y Prisma (54 modelos).",
      "Pagos con Wompi confirmados por webhook con firma verificada.",
      "Demo: github.com/nankuphoto-sys/bot-whatsapp",
      "Orbe, un globo 3D con datos en vivo.",
    ]);
  });

  it("con puntos de lista (Word, texto plano) cada punto es una viñeta, aunque no acabe en punto", () => {
    expect(vinetasDe(["• Reduje el tiempo de carga", "• Armé 12 sitios con WordPress", "- Integré pagos"])).toEqual([
      "Reduje el tiempo de carga",
      "Armé 12 sitios con WordPress",
      "Integré pagos",
    ]);
  });

  it("una viñeta corta de una línea sin punto no se toma por línea de contexto si es la única", () => {
    expect(vinetasDe(["Sitio con catálogo y reservas por WhatsApp: ewavibes.netlify.app"])).toHaveLength(1);
  });

  it("señala las viñetas que empiezan con «apoyo en», «responsable de»…", () => {
    const texto = BASE.replace("Integré pagos con Mercado Pago en 3 tiendas.", "Apoyo en la integración de pagos con Mercado Pago.\nResponsable de la atención de tickets de soporte.");
    const o = observaciones(texto).filter((x) => /Dice que estabas ahí/.test(x.mensaje));
    // La cita se recorta si es larga, así que se comprueba el comienzo, no la frase entera.
    expect(o).toHaveLength(2);
    expect(o[0]?.cita).toMatch(/^«Apoyo en la integración de pagos/);
    expect(o[1]?.cita).toMatch(/^«Responsable de la atención de tickets/);
    expect(o[0]?.cargo).toMatch(/^Practicante de Desarrollo Web/);
  });

  it("señala un cargo con varias viñetas y ninguna cifra, y no inventa ninguna", () => {
    const texto = BASE.replace("Armé 12 sitios en WordPress", "Armé sitios en WordPress").replace("en 3 tiendas", "en varias tiendas");
    const o = observaciones(texto);
    expect(o).toHaveLength(1);
    expect(o[0]).toMatchObject({ cargo: expect.stringMatching(/^Practicante/), mensaje: expect.stringMatching(/Ninguna viñeta trae una cifra.*no lo inventes/) });
    expect(JSON.stringify(o)).not.toMatch(/\d+ (usuarios|%)/);
  });

  it("un cargo con una sola viñeta sin cifra no se señala (no hay con qué comparar)", () => {
    expect(mensajes(BASE.replace("Integré pagos con Mercado Pago en 3 tiendas.\n", "").replace("Armé 12 sitios", "Armé sitios"))).toEqual([]);
  });

  it("señala un cargo sin descripción", () => {
    const texto = BASE.replace("Armé 12 sitios en WordPress con HTML, CSS y JavaScript.\nIntegré pagos con Mercado Pago en 3 tiendas.\n", "");
    expect(observaciones(texto)).toEqual([{ cargo: expect.stringMatching(/^Practicante/), mensaje: expect.stringMatching(/No tiene descripción/) }]);
  });

  it("señala una viñeta larguísima, con sus palabras", () => {
    const larga = `Construí ${"un módulo muy completo ".repeat(12)}con 5 pruebas.`;
    const o = observaciones(BASE.replace("Armé 12 sitios en WordPress con HTML, CSS y JavaScript.", larga));
    expect(o).toHaveLength(1);
    expect(o[0]?.mensaje).toMatch(new RegExp(`Tiene (\\d+) palabras`));
    expect(Number(o[0]?.mensaje.match(/Tiene (\d+) palabras/)?.[1])).toBeGreaterThan(MAX_PALABRAS_VINETA);
  });

  it("señala el mismo verbo al inicio de 3 viñetas o más, con tilde", () => {
    const texto = BASE.replace(
      "Reduje el tiempo de carga de la página de producto de 4,1 s a 1,8 s.",
      "Construí el módulo de pagos en 2 semanas.\nConstruí el panel de pedidos con 5 gráficas.",
    );
    expect(mensajes(texto)).toEqual([expect.stringMatching(/3 viñetas empiezan con «construí»/)]);
  });

  it("un título de sección que no reconoce («OTROS PROYECTOS») no cuenta como viñeta", () => {
    const texto = BASE.replace("HABILIDADES\n", "OTROS PROYECTOS\nRecetario con Next.js — oct. 2026\nAplicación con 3 vistas y autenticación.\nHABILIDADES\n");
    expect(seccion(texto, "experiencia")?.resumen).toBe("3 entradas · 5 viñetas · 5 con cifra");
  });

  it("una sección con el título de letras separadas no se revisa (ya salió en la prueba de legibilidad)", () => {
    const texto = BASE.replace("\nEXPERIENCIA\n", "\nE X P E R I E N C I A\n");
    expect(seccion(texto, "experiencia")).toBeUndefined();
  });
});

describe("perfil, habilidades, formación e idiomas", () => {
  const conPerfil = (perfil: string) => BASE.replace(/PERFIL\n[\s\S]*?\nEXPERIENCIA/, `PERFIL\n${perfil}\nEXPERIENCIA`);

  it("perfil: muy corto, muy largo y con lugares comunes", () => {
    expect(mensajes(conPerfil("Desarrollador frontend con ganas de aprender."))).toEqual([expect.stringMatching(/muy corto/)]);
    expect(mensajes(conPerfil("Construyo tiendas en línea con React. ".repeat(25)))).toEqual([expect.stringMatching(/Tiene 1\d\d palabras. Lo ideal son 3 o 4 líneas/)]);
    const comunes = mensajes(
      conPerfil(
        "Persona proactiva y apasionada por la tecnología, orientada a resultados. Construyo tiendas en línea con React y TypeScript, y mantengo 140 pruebas de componentes que corren en cada cambio.",
      ),
    );
    expect(comunes).toEqual([expect.stringMatching(/«proactivo», «apasionado», «orientado a resultados»/)]);
  });

  it("habilidades: pocas, demasiadas y repetidas", () => {
    expect(mensajes(BASE.replace(/React, TypeScript, JavaScript, Next\.js, Redux Toolkit, HTML, CSS/, "React, CSS"))).toEqual([expect.stringMatching(/Solo reconocí 2 términos/)]);
    const muchas = Array.from({ length: 65 }, (_, i) => `Herramienta${i}`).join(", ");
    expect(mensajes(BASE.replace(/React, TypeScript, JavaScript, Next\.js, Redux Toolkit, HTML, CSS/, muchas))).toEqual([expect.stringMatching(/unos 65 términos/)]);
    expect(
      mensajes(BASE.replace(/React, TypeScript, JavaScript, Next\.js, Redux Toolkit, HTML, CSS/, "React, TypeScript, JavaScript, Next.js, react, Typescript, HTML, CSS")),
    ).toEqual([expect.stringMatching(/Repetidos: «react», «Typescript»/)]);
  });

  it("formación: pide el año", () => {
    expect(mensajes(BASE.replace("SENA (2021 – 2023)", "SENA"))).toEqual([expect.stringMatching(/No encontré ningún año/)]);
    expect(mensajes(BASE.replace("SENA (2021 – 2023)", "SENA (en curso)"))).toEqual([]);
  });

  it("idiomas: un idioma sin nivel se señala; con nivel o el español nativo, no", () => {
    expect(mensajes(BASE.replace("Inglés intermedio (B1)", "Inglés"))).toEqual([expect.stringMatching(/«Inglés» no trae nivel/)]);
    expect(mensajes(BASE.replace("Español nativo · Inglés intermedio (B1)", "Español nativo · Inglés básico"))).toEqual([]);
    expect(mensajes(BASE.replace("Español nativo · Inglés intermedio (B1)", "Inglés · Portugués básico"))).toEqual([expect.stringMatching(/«Inglés» no trae nivel/)]);
  });
});

describe("tieneCifra", () => {
  it.each(["Reduje la carga de 4,1 s a 1,8 s", "Más de 400 pruebas", "84/84 requisitos", "mejoró un 30% la conversión", "2.000 pedidos"])("cuenta: %s", (t) => {
    expect(tieneCifra(t)).toBe(true);
  });

  it.each([
    "jul. 2026 – actualidad",
    "Cifrado AES-256-GCM de datos",
    "Sitio en ewavibes.netlify.app",
    "H.264 y HEVC",
    "Next.js con Tailwind",
    "SENA (2021 – 2023)",
  ])("no cuenta: %s", (t) => {
    expect(tieneCifra(t)).toBe(false);
  });
});
