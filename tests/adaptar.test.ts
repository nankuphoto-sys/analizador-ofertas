import { describe, expect, it } from "vitest";
import { adaptacionEnMarkdown, adaptarHojaDeVida } from "../src/adaptar.js";
import { contieneFrase } from "../src/hojaDeVida.js";

const HOJA = `Laura Gómez Ruiz
Desarrolladora Frontend · React · TypeScript
Medellín, Colombia · laura.gomez.dev@example.com

PERFIL
Desarrolladora frontend con experiencia construyendo tiendas en línea. Me enfoco en el rendimiento.

EXPERIENCIA
Desarrolladora Frontend — Tiendas Aurora · mar. 2024 – actualidad
- Reduje el tiempo de carga de la página de producto de 4,1 s a 1,8 s.
- Construí el catálogo y el carrito con React y TypeScript.
- Consumo de API REST y GraphQL con Apollo Client.

Practicante de Desarrollo Web — Agencia Pixel · jul. 2023 – feb. 2024
- Sitios en WordPress con HTML, CSS y JavaScript.
- Integré una base de datos PostgreSQL para el inventario.

PROYECTOS
Recetario — aplicación con Firebase y Vercel · 2024
- Aplicación de recetas con autenticación y Firestore.
Panel de pedidos — Next.js y PostgreSQL · 2025
- Panel con Next.js y Prisma sobre PostgreSQL, con 40 pruebas.

HABILIDADES
Frontend: React, TypeScript, JavaScript, Next.js, HTML, CSS
Datos: PostgreSQL, Prisma, Firebase

FORMACIÓN
Tecnóloga en Análisis y Desarrollo de Software, SENA (2023)`;

const OFERTA = `Desarrollador Full Stack — Rutaviva
Requisitos: React, PostgreSQL y Docker. Será un plus: AWS.`;

describe("adaptarHojaDeVida", () => {
  const a = adaptarHojaDeVida(HOJA, OFERTA);

  it("separa lo que la oferta pide, lo que tienes y lo que te falta", () => {
    expect(a.pide).toEqual(["React", "PostgreSQL", "Docker", "AWS"]);
    expect(a.tienes).toEqual(["React", "PostgreSQL"]);
    expect(a.teFalta).toEqual(["Docker", "AWS"]);
  });

  it("no pone entre lo que tienes nada que la hoja de vida no diga", () => {
    expect(a.tienes).not.toContain("Docker");
    expect(a.tienes).not.toContain("AWS");
  });

  it("dentro de un cargo sube primero las viñetas que hablan de la oferta, sin perder ninguna", () => {
    const aurora = a.experiencia[0]!;
    expect(aurora.titulo).toMatch(/^Desarrolladora Frontend — Tiendas Aurora/);
    expect(aurora.vinetas[0]?.texto).toBe("Construí el catálogo y el carrito con React y TypeScript.");
    expect(aurora.vinetas.map((v) => v.texto)).toHaveLength(3);
  });

  it("la experiencia conserva su orden cronológico, aunque otro cargo se parezca más", () => {
    expect(a.experiencia.map((e) => e.titulo.split(" — ")[0])).toEqual(["Desarrolladora Frontend", "Practicante de Desarrollo Web"]);
  });

  it("los proyectos se ordenan por parecido con la oferta y los que no se parecen quedan al final", () => {
    expect(a.proyectos.map((p) => p.titulo.split(" — ")[0])).toEqual(["Panel de pedidos", "Recetario"]);
    expect(a.proyectos[1]?.coincide).toEqual([]);
  });

  it("pone primero las habilidades que nombra la oferta, sin etiquetas y sin repetir", () => {
    expect(a.habilidadesPrimero).toEqual(["React", "PostgreSQL"]);
    expect(a.habilidadesResto).toEqual(["TypeScript", "JavaScript", "Next.js", "HTML", "CSS", "Prisma", "Firebase"]);
  });

  it("avisa de lo que tienes, la oferta pide y tu perfil no nombra", () => {
    expect(a.fueraDelPerfil).toEqual(expect.arrayContaining(["React", "PostgreSQL"]));
    expect(adaptarHojaDeVida(HOJA.replace("tiendas en línea", "tiendas en línea con React y PostgreSQL"), OFERTA).fueraDelPerfil).toEqual([]);
  });

  it("no agrega ni una palabra: cada viñeta, perfil y habilidad sale copiada de la hoja de vida", () => {
    const textos = [
      ...a.perfil,
      ...[...a.experiencia, ...a.proyectos].flatMap((e) => [e.titulo, ...e.vinetas.map((v) => v.texto)]),
      ...a.habilidadesPrimero,
      ...a.habilidadesResto,
    ];
    expect(textos.length).toBeGreaterThan(10);
    for (const t of textos) expect(contieneFrase(HOJA, t), t).toBe(true);
  });

  it("una oferta sin tecnologías conocidas no reordena nada ni afirma nada", () => {
    const b = adaptarHojaDeVida(HOJA, "Auxiliar administrativo. Se valora buena actitud.");
    expect(b.pide).toEqual([]);
    expect(b.habilidadesPrimero).toEqual([]);
    expect(b.experiencia[0]?.vinetas.map((v) => v.texto)[0]).toBe("Reduje el tiempo de carga de la página de producto de 4,1 s a 1,8 s.");
    expect(adaptacionEnMarkdown(b, "Auxiliar")).toMatch(/No reconocí ninguna tecnología/);
  });

  it("una sección con el título de letras separadas no se usa", () => {
    const b = adaptarHojaDeVida(HOJA.replace("\nPROYECTOS\n", "\nP R O Y E C T O S\n"), OFERTA);
    expect(b.proyectos).toEqual([]);
  });
});

describe("adaptacionEnMarkdown", () => {
  const md = adaptacionEnMarkdown(adaptarHojaDeVida(HOJA, OFERTA), "Desarrollador Full Stack — Rutaviva");

  it("dice qué falta y que no se debe afirmar", () => {
    expect(md).toMatch(/\*\*No lo tienes \(no lo afirmes\):\*\* Docker, AWS/);
  });

  it("incluye las secciones y no repite el título de una sección sin cargos", () => {
    expect(md).toMatch(/^## Perfil$/m);
    expect(md).toMatch(/^## Habilidades$/m);
    expect(md).not.toMatch(/^### (Experiencia|Proyectos)$/m);
  });
});
