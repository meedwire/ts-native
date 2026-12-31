// Assa TTFs em modulos TS de dados (`AppFontBake`) para fixtures e exemplos: o MESMO assador que o provider usa no
// app compilado (packages/ts-native-ui-app/src/font-bake). Uso:
//
//   bun run scripts/generate/ui-font-bake.ts --out=<arquivo.ts> --types=<especificador de app-font-types> \
//       EXPORT=<arquivo.ttf>@<peso> [EXPORT2=<arquivo2.ttf>@<peso>] [--points=e88a,e838] [--words=home,star]
//
// `--points`: os icones, em hexadecimal; `--words`: os que se escrevem por nome (no app, os que ele cita: `font-faces.ts`).
// `@<peso>` so escolhe o TTF de fallback (>= 600: Roboto Bold; senao Roboto Regular).
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { bakeAppFontFile, defaultFallbackFontPath, emitAppFontBakeModule } from "../../packages/ts-native-ui-app/src/font-bake/bake";

const ROOT = resolve(import.meta.dir, "../..");
let out = "";
let fallbackMaxCodepoint: number | undefined;
let points: number[] = [], words: string[] = [];
const entries: Array<{ name: string; path: string; weight: number }> = [];
for (const arg of process.argv.slice(2)) {
  if (arg.startsWith("--out=")) out = resolve(arg.slice(6));
  else if (arg.startsWith("--fallback-max=")) fallbackMaxCodepoint = Number(arg.slice(15));
  else if (arg.startsWith("--points=")) points = arg.slice(9).split(",").map((point) => Number.parseInt(point, 16));
  else if (arg.startsWith("--words=")) words = arg.slice(8).split(",");
  else if (arg.includes("=")) {
    const eq = arg.indexOf("=");
    const [file, weight] = arg.slice(eq + 1).split("@");
    entries.push({ name: arg.slice(0, eq), path: resolve(file!), weight: Number(weight ?? 400) });
  }
}
if (out === "" || entries.length === 0) {
  console.error("uso: ui-font-bake --out=<arquivo.ts> NOME=<arquivo.ttf>@<peso> ...");
  process.exit(2);
}
const typesPath = resolve(ROOT, "packages/ts-native-ui-engine/src/text/app-font-types");
let typesSpecifier = relative(dirname(out), typesPath);
if (!typesSpecifier.startsWith(".")) typesSpecifier = "../" + typesSpecifier;
const parts: string[] = [];
for (const entry of entries) {
  const bake = bakeAppFontFile(entry.path, { fallbackMaxCodepoint, points, words, fallbackPath: defaultFallbackFontPath(entry.weight), label: entry.name });
  const text = emitAppFontBakeModule(entry.name, bake, typesSpecifier);
  parts.push(parts.length === 0 ? text : text.split("\n").filter((line) => !line.startsWith("// GERADO") && !line.startsWith("import type")).join("\n"));
  console.log(`[ui-font-bake] ${entry.name}: contornos ${bake.metrics.outlines.length} B fallback=${bake.fallbackGlyphCount} sem-fonte=${bake.missingGlyphCount} kern=${bake.metrics.kernColumns} classes`);
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, parts.join("\n"));
console.log(`[ui-font-bake] escreveu ${out}`);
