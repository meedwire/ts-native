// Assa TTFs em modulos TS de dados (`AppFontBake`) para fixtures e exemplos: o MESMO assador que o provider usa no
// app compilado (packages/ts-native-ui-app/src/font-bake). Uso:
//
//   bun run scripts/generate/ui-font-bake.ts --out=<arquivo.ts> --types=<especificador de app-font-types> \
//       EXPORT=<arquivo.ttf>@<peso> [EXPORT2=<arquivo2.ttf>@<peso>] [--base-px=48]
//
// `@<peso>` so escolhe o TTF de fallback (>= 600: Roboto Bold; senao Roboto Regular).
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { bakeAppFontFile, defaultFallbackFontPath, emitAppFontBakeModule } from "../../packages/ts-native-ui-app/src/font-bake/bake";

const ROOT = resolve(import.meta.dir, "../..");
let out = "";
let basePx: number | undefined;
let fallbackMaxCodepoint: number | undefined;
const entries: Array<{ name: string; path: string; weight: number }> = [];
for (const arg of process.argv.slice(2)) {
  if (arg.startsWith("--out=")) out = resolve(arg.slice(6));
  else if (arg.startsWith("--base-px=")) basePx = Number(arg.slice(10));
  else if (arg.startsWith("--fallback-max=")) fallbackMaxCodepoint = Number(arg.slice(15));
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
  const bake = bakeAppFontFile(entry.path, { basePx, fallbackMaxCodepoint, fallbackPath: defaultFallbackFontPath(entry.weight), label: entry.name });
  const text = emitAppFontBakeModule(entry.name, bake, typesSpecifier);
  parts.push(parts.length === 0 ? text : text.split("\n").filter((line) => !line.startsWith("// GERADO") && !line.startsWith("import type")).join("\n"));
  const atlasBytes = Buffer.from(bake.atlasRleBase64, "base64").length;
  console.log(`[ui-font-bake] ${entry.name}: atlas ${bake.atlasWidth}x${bake.atlasHeight} (${atlasBytes} B) glifos=${bake.glyphs.length / 10} fallback=${bake.fallbackGlyphCount} sem-fonte=${bake.missingGlyphCount} kern=${bake.metrics.kernColumns} classes`);
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, parts.join("\n"));
console.log(`[ui-font-bake] escreveu ${out}`);
