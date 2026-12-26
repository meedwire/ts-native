// Assets SVG do app (`<img src="x.svg">`) embutidos no programa gerado: o provider varre os fontes do app atras de literais
// `*.svg` que apontam para arquivo existente, le o markup na compilacao e emite `ntuiSvgAssetRegister(literal, markup)`.
// O motor desenha o SVG (o decodificador do host nao le SVG); nada de arquivo ou rede em tempo de execucao.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileOf } from "./packages.ts";

export interface SvgAssetParts {
  importLines: string;
  registerCalls: string;
}

const MAX_SVG_BYTES = 256 * 1024;
const SOURCE_FILE = /\.(tsx|ts|jsx|js)$/;
const SVG_LITERAL = /["'`]([^"'`\s\\]+\.svg)["'`]/g;

function specifier(fromFile: string, toFile: string): string {
  let s = relative(dirname(fromFile), toFile).replaceAll("\\", "/");
  if (!s.startsWith(".")) s = `./${s}`;
  return s;
}

function collectSourceFiles(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collectSourceFiles(full, out);
    else if (SOURCE_FILE.test(entry.name) && !entry.name.endsWith(".d.ts")) out.push(full);
  }
}

/** Literais `*.svg` dos fontes de `appDir` e do `css` do app que resolvem (relativos a pasta do app) para um arquivo existente. */
export function createSvgAssetParts(appDir: string, programPath: string, css = ""): SvgAssetParts {
  const files: string[] = [];
  collectSourceFiles(appDir, files);
  const registered = new Set<string>();
  let calls = "";
  for (const text of [...files.sort().map((file) => readFileSync(file, "utf8")), css]) {
    for (const match of text.matchAll(SVG_LITERAL)) {
      const literal = match[1] ?? "";
      if (literal.length === 0 || registered.has(literal) || /^[a-z][a-z0-9+.-]*:/i.test(literal)) continue;
      const candidate = resolve(appDir, literal);
      if (!existsSync(candidate) || statSync(candidate).size > MAX_SVG_BYTES) continue;
      registered.add(literal);
      calls += `  __ntui_svg_asset_register(${JSON.stringify(literal)}, ${JSON.stringify(readFileSync(candidate, "utf8"))});\n`;
    }
  }
  if (calls === "") return { importLines: "", registerCalls: "" };
  const registry = fileOf("@meedwire/ts-native-ui-engine", "src/svg/svg-registry.ts");
  return {
    importLines: `import { ntuiSvgAssetRegister as __ntui_svg_asset_register } from ${JSON.stringify(specifier(programPath, registry))};\n`,
    registerCalls: calls,
  };
}
