// The two faces that come with the engine (packages/ts-native-ui-engine/src/text/generated/bundled-font-metrics.ts), read from their TTF by the
// same code that reads a font of the app. Advances and kerning (GPOS `kern`, as Chrome applies it) are in units of the font.
//
//   bun run scripts/generate/gen-font-metrics.ts
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { bakeAppFontFile, defaultFallbackFontPath, metricLines } from "../../packages/ts-native-ui-app/src/font-bake/bake";

const OUT = resolve(import.meta.dir, "../../packages/ts-native-ui-engine/src/text/generated/bundled-font-metrics.ts");
const FACES = [{ name: "BUNDLED_SANS_SERIF_METRICS", family: "sans-serif", weight: 400 }, { name: "BUNDLED_SANS_SERIF_700_METRICS", family: "sans-serif-700", weight: 700 }];
let out = `// Written by scripts/generate/gen-font-metrics.ts: do not edit. The fields are explained in ../faces.ts.
import type { BundledFaceMetrics } from "../faces";
`;
for (const { name, family, weight } of FACES) {
  const bake = bakeAppFontFile(defaultFallbackFontPath(weight));
  if (bake.missingGlyphCount > 0) throw new Error(`${family}: ${bake.missingGlyphCount} letters are not in the font`);
  out += `\nexport const ${name}: BundledFaceMetrics = {\n${metricLines({ ...bake.metrics, family }).map((line) => `  ${line}\n`).join("")}};\n`;
}
writeFileSync(OUT, out);
console.log(`${OUT}: ${out.length} bytes`);
