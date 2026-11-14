import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// equipo-agentes/ es la fuente y .claude/ la copia que lee Claude Code (ver README). Si se editó una y no la otra,
// el equipo corre con permisos o instrucciones distintos de los que se revisaron.
const RAIZ = resolve(import.meta.dirname, "..");

function archivos(carpeta, base = carpeta) {
  return readdirSync(carpeta).flatMap((nombre) => {
    const ruta = join(carpeta, nombre);
    return statSync(ruta).isDirectory() ? archivos(ruta, base) : [ruta.slice(base.length + 1)];
  });
}

// Se comparan los archivos de equipo-agentes/. .claude/ puede tener más (settings.local.json es local de cada persona).
const fuente = resolve(RAIZ, "equipo-agentes");
const copia = resolve(RAIZ, ".claude");
const leer = (ruta) => readFileSync(ruta, "utf8").replace(/\r\n/g, "\n");

describe("equipo-agentes/ y .claude/", () => {
  it.each(archivos(fuente))("%s es idéntico en .claude/ (corre: xcopy equipo-agentes .claude /E /I /Y)", (relativa) => {
    expect(leer(join(copia, relativa))).toBe(leer(join(fuente, relativa)));
  });
});
