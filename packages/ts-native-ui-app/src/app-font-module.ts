// Fontes do app JA ASSADAS dentro do programa gerado (`program.ts`): para cada `@font-face` com TTF local o provider le o arquivo, assa
// (medida + contornos, `font-bake/bake.ts`) e emite os dados como TS puro no proprio fonte. O programa
// registra as faces ANTES de `registerFontAsset`, entao a PRIMEIRA medida de texto ja usa a fonte do app e os contornos
// ja estao no binario: nada espera arquivo nem rede (equivale a `font-display: block` com a fonte pronta).
import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { createHash } from "node:crypto";
import { bakeAppFont, defaultFallbackFontPath, emitAppFontBakeModule } from "./font-bake/bake";
import { fileOf } from "./packages.ts";

export interface AppFontDeclaration {
  family: string;
  assetPath: string;
  weight: number;
  style: string;
}

export interface AppFontParts {
  importLines: string;
  declarations: string;
  registerCalls: string;
}

// Of the same file, for who writes the program many times (`live/server.ts`, at each stylesheet that is saved).
const written = new Map<string, string>();

function specifier(fromFile: string, toFile: string): string {
  let s = relative(dirname(fromFile), toFile).replaceAll("\\", "/");
  if (!s.startsWith(".")) s = `./${s}`;
  return s;
}

/**
 * `searchDirs` = pastas onde `src: url(...)` resolve: a do .css que declara (regra do CSS) e, por fim, a do app. Como no
 * Chrome, arquivo ausente NAO e erro: a face nao e registrada (cai na proxima familia; Roboto embutido segue valendo) e
 * o compilador AVISA o caminho.
 */
export function createAppFontParts(declarations: readonly AppFontDeclaration[], programPath: string, searchDirs: readonly string[]): AppFontParts {
  if (declarations.length === 0) return { importLines: "", declarations: "", registerCalls: "" };
  const textDir = fileOf("@meedwire/ts-native-ui-engine", "src/text");
  const importLines =
    `import { registerAppFontBake as __ntui_register_app_font_bake } from ${JSON.stringify(specifier(programPath, resolve(textDir, "app-fonts.ts")))};\n` +
    `import type { AppFontBake as __NtuiAppFontBake } from ${JSON.stringify(specifier(programPath, resolve(textDir, "app-font-types.ts")))};\n`;
  const seen = new Map<string, string>();
  const blocks: string[] = [];
  let calls = "";
  let index = 0;
  for (const declaration of declarations) {
    if (seen.has(declaration.assetPath)) continue;
    let file = "";
    for (const dir of searchDirs) {
      const candidate = resolve(dir, declaration.assetPath);
      if (existsSync(candidate)) { file = candidate; break; }
    }
    if (file === "") {
      console.warn(`[compile] [ts-native-ui] AVISO @font-face "${declaration.family}": arquivo de fonte nao encontrado (src: url(${declaration.assetPath}), procurado em ${searchDirs.join(", ")}); a face nao sera registrada.`);
      continue;
    }
    const bytes = new Uint8Array(readFileSync(file));
    const digest = createHash("sha1").update(bytes).digest("hex"), fallback = defaultFallbackFontPath(declaration.weight);
    const name = `__NTUI_APP_FONT_${index}_${digest.slice(0, 8).toUpperCase()}`, key = [name, digest, fallback, declaration.family].join("\n");
    let emitted = written.get(key);
    if (emitted === undefined) {
      const bake = bakeAppFont(bytes, { fallbackTtf: new Uint8Array(readFileSync(fallback)), fallbackMaxCodepoint: 126, label: declaration.family });
      emitted = emitAppFontBakeModule(name, bake, "x")
        .split("\n")
        .filter((line) => !line.startsWith("//") && !line.startsWith("import type"))
        .join("\n")
        .replace(`export const ${name}: AppFontBake`, `const ${name}: __NtuiAppFontBake`);
      written.set(key, emitted);
    }
    blocks.push(emitted);
    seen.set(declaration.assetPath, name);
    calls += `  __ntui_register_app_font_bake(${JSON.stringify(declaration.assetPath)}, ${name});\n`;
    index += 1;
  }
  if (blocks.length === 0) return { importLines: "", declarations: "", registerCalls: "" };
  return { importLines, declarations: blocks.join("\n"), registerCalls: calls };
}

export function appDirOf(entryPath: string): string {
  return dirname(entryPath);
}
