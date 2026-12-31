// Fontes do app JA ASSADAS dentro do programa gerado (`program.ts`): para cada `@font-face` com arquivo local (TTF, WOFF ou WOFF2) o provider le o arquivo, assa
// (medida + contornos, `font-bake/bake.ts`; dos icones, so os que o app cita: `font-faces.ts`) e emite os dados como TS puro no proprio fonte. O programa
// registra as faces ANTES de `registerFontAsset`, entao a PRIMEIRA medida de texto ja usa a fonte do app e os contornos
// ja estao no binario: nada espera arquivo nem rede (equivale a `font-display: block` com a fonte pronta).
import { readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { createHash } from "node:crypto";
import { bakeFont, defaultFallbackFontPath, emitAppFontBakeModule, iconNames } from "./font-bake/bake";
import { openFont } from "./font-bake/font-file.ts";
import { readTtf, type TtfFont } from "./font-bake/ttf-reader.ts";
import { joinFonts, type FontPart } from "./font-bake/join-fonts.ts";
import { fontFileIn, isPrivate, type AppFontDeclaration } from "./font-faces.ts";
import { fileOf } from "./packages.ts";

export interface AppFontParts {
  importLines: string;
  declarations: string;
  registerCalls: string;
  // Whether one of them shows names as icons (`icon-words.ts`).
  words: boolean;
}

// Of the same file, for who writes the program many times (`live/server.ts`, at each stylesheet that is saved).
const written = new Map<string, string>(), opened = new Map<string, TtfFont>();

function specifier(fromFile: string, toFile: string): string {
  let s = relative(dirname(fromFile), toFile).replaceAll("\\", "/");
  if (!s.startsWith(".")) s = `./${s}`;
  return s;
}

/** The font of a face, of its file or files that are there, and the paths of those that are not. */
export function openFace(face: AppFontDeclaration, dirs: readonly string[]): { font: TtfFont | undefined; digest: string; lacks: string[] } {
  const parts: FontPart[] = [], lacks: string[] = [], digests: string[] = [];
  for (const { assetPath, ranges } of face.parts ?? [{ assetPath: face.assetPath, ranges: undefined }]) {
    const file = fontFileIn(dirs, assetPath);
    if (file === undefined) { lacks.push(assetPath); continue; }
    const bytes = new Uint8Array(readFileSync(file)), digest = createHash("sha1").update(bytes).digest("hex"), font = opened.get(digest) ?? readTtf(openFont(bytes, file));
    opened.set(digest, font);
    parts.push(ranges === undefined ? { font } : { font, ranges });
    digests.push(ranges === undefined ? digest : `${digest} ${ranges.join()}`);
  }
  if (parts.length === 0) return { font: undefined, digest: "", lacks };
  return { font: joinFonts(parts), digest: digests.length === 1 && parts[0]!.ranges === undefined ? digests[0]! : createHash("sha1").update(digests.join("\n")).digest("hex"), lacks };
}
/** The letters of the files of a face that has a `unicode-range`: who writes one says which letters the app may show. Not the icons, that are thousands. */
export function rangePoints(face: AppFontDeclaration, font: TtfFont): number[] {
  const ranges = (face.parts ?? []).flatMap((part) => part.ranges ?? []);
  return ranges.length === 0 ? [] : [...font.cmap.keys()].filter((point) => !isPrivate(point) && ranges.some(([from, to]) => point >= from && point <= to));
}

/**
 * `searchDirs` = pastas onde `src: url(...)` resolve: a do .css que declara (regra do CSS) e, por fim, a do app. Como no
 * Chrome, arquivo ausente NAO e erro: a face nao e registrada (cai na proxima familia; Roboto embutido segue valendo) e
 * o compilador AVISA o caminho.
 */
export function createAppFontParts(declarations: readonly AppFontDeclaration[], programPath: string, searchDirs: readonly string[], points: ReadonlySet<number> = new Set(), words: () => ReadonlySet<string> = () => new Set()): AppFontParts {
  if (declarations.length === 0) return { importLines: "", declarations: "", registerCalls: "", words: false };
  const textDir = fileOf("@meedwire/ts-native-ui-engine", "src/text");
  const importLines =
    `import { registerAppFontBake as __ntui_register_app_font_bake } from ${JSON.stringify(specifier(programPath, resolve(textDir, "app-fonts.ts")))};\n` +
    `import type { AppFontBake as __NtuiAppFontBake } from ${JSON.stringify(specifier(programPath, resolve(textDir, "app-font-types.ts")))};\n`;
  const seen = new Map<string, string>();
  const blocks: string[] = [];
  let calls = "";
  let index = 0, joins = false;
  for (const declaration of declarations) {
    if (seen.has(declaration.assetPath)) continue;
    const { font, digest, lacks } = openFace(declaration, searchDirs);
    for (const path of lacks) console.warn(`[compile] [ts-native-ui] AVISO @font-face "${declaration.family}": arquivo de fonte nao encontrado (src: url(${path}), procurado em ${searchDirs.join(", ")}); ${font === undefined ? "a face nao sera registrada" : "as letras dele ficam de fora"}.`);
    if (font === undefined) continue;
    const fallback = defaultFallbackFontPath(declaration.weight);
    const names = iconNames(font, words);
    if (names.length > 0) joins = true;
    const name = `__NTUI_APP_FONT_${index}_${digest.slice(0, 8).toUpperCase()}`, key = [name, digest, fallback, declaration.family, [...points].join(), names.join()].join("\n");
    let emitted = written.get(key);
    if (emitted === undefined) {
      const bake = bakeFont(font, digest, { fallbackTtf: new Uint8Array(readFileSync(fallback)), fallbackMaxCodepoint: 126, points: [...points, ...rangePoints(declaration, font)], words: names, label: declaration.family });
      if (bake.points.length > 0) console.log(`[compile] [ts-native-ui] font "${declaration.family}": ${bake.points.length} letters or icons that the app names or a \`unicode-range\` has${bake.words.length > 0 ? ` (${bake.words.length} by a word)` : ""}, besides the ones of every font`);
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
  if (blocks.length === 0) return { importLines: "", declarations: "", registerCalls: "", words: false };
  return { importLines, declarations: blocks.join("\n"), registerCalls: calls, words: joins };
}

export function appDirOf(entryPath: string): string {
  return dirname(entryPath);
}
