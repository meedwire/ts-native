// Generate the canonical, cross-platform font-metrics table (single source of truth).
//
// Compiles scripts/generate/font-metrics-dumper.c (shared host bake) and, for each bundled
// font, emits EM-normalized advances for the engine: packages/ts-native-ui-engine/src/text/generated/bundled-font-metrics.ts
//
// Os avancos saem em UNIDADES DE FONTE (hmtx, inteiros) e `baseSize` = unitsPerEm, entao
// width_px = sum(units) * fontSize / unitsPerEm em todo consumidor, sem o erro de arredondamento
// do antigo milesimo de em (0,0005 em por glifo) que o Chrome nao tem. O kerning de pares (GPOS
// `kern`) viaja como tabela por CLASSES: kernFirst[cp] x kernSecond[cp] -> kernMatrix.
// Isso garante measure == render em todas as plataformas e o mesmo numero do Chrome (HarfBuzz).
//
//   bun run scripts/generate/gen-font-metrics.ts
import { spawnSync } from "child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { resolve } from "path";
import { fontExtraAdvanceCodepoints } from "../../packages/ts-native-ui-engine/src/text/translit";
import { readTtf } from "../lib/ttf-kerning";

const ROOT = resolve(import.meta.dir, "../..");
// Build-only parity oracle (relocated from packages/ts-native-compiler/src/runtime/macos/text
// in Phase C4 — the runtime no longer ships the C text stack).
const TEXT_ORACLE = resolve(ROOT, "scripts/generate/text-oracle");
const DUMPER_SRC = resolve(ROOT, "scripts/generate/font-metrics-dumper.c");
const DUMPER_BIN = resolve(ROOT, ".cache/font-metrics-dumper");
const QUAD_DUMPER_SRC = resolve(ROOT, "scripts/generate/text-quad-dumper.c");
const QUAD_DUMPER_BIN = resolve(ROOT, ".cache/text-quad-dumper");
const OUT_DIR = resolve(ROOT, "packages/ts-native-ui-engine/src/text/generated");
const TS_OUT = resolve(OUT_DIR, "bundled-font-metrics.ts");

// Bundled fonts -> the CSS families they back. Add more as fonts are bundled.
//
// basePx  = tamanho do EM (CSS) em que os glifos sao rasterizados (o quad escala
//           a partir dele; antes era a altura hhea, 1,32-1,60x o em; assar acima do tamanho de tela evita upscale borrado).
// atlasDim = lado do atlas A8 em px. E o custo direto de memoria: o bitmap
//           inteiro vira textura GL E vai no APK (dim*dim bytes), entao vale o
//           MENOR valor em que os glifos ainda cabem.
interface BundledFont {
  readonly family: string;
  readonly aliases: readonly string[];
  readonly path: string;
  readonly basePx?: number;
  readonly atlasDim?: number;
}

const FONTS: readonly BundledFont[] = [
  {
    family: "sans-serif",
    aliases: ["sans-serif", "roboto", "default", ""],
    path: resolve(ROOT, "packages/ts-native-ui-app/fonts/Roboto-Regular.ttf"),
    basePx: 36,
    atlasDim: 768,
  },
  // Peso >= 600 da familia padrao (sans-serif/roboto): uma FACE bold propria, nao negrito
  // sintetico (medicao e raster usam a mesma tabela). Peso 500 fica no regular.
  {
    family: "sans-serif-700",
    aliases: ["sans-serif-700"],
    path: resolve(ROOT, "packages/ts-native-ui-app/fonts/Roboto-Bold.ttf"),
    basePx: 36,
    atlasDim: 768,
  },
];

function compileDumper(): void {
  mkdirSync(resolve(ROOT, ".cache"), { recursive: true });
  const res = spawnSync(
    "cc",
    ["-O2", "-I", TEXT_ORACLE, DUMPER_SRC, resolve(TEXT_ORACLE, "font_manager.c"), resolve(TEXT_ORACLE, "utf8.c"), "-lm", "-o", DUMPER_BIN],
    { cwd: ROOT, encoding: "utf8" },
  );
  if (res.status !== 0) throw new Error(`dumper compile failed:\n${res.stderr}`);
}

function compileQuadDumper(): void {
  mkdirSync(resolve(ROOT, ".cache"), { recursive: true });
  const res = spawnSync(
    "cc",
    [
      "-O2",
      "-I",
      TEXT_ORACLE,
      QUAD_DUMPER_SRC,
      resolve(TEXT_ORACLE, "text_layout.c"),
      resolve(TEXT_ORACLE, "font_manager.c"),
      resolve(TEXT_ORACLE, "utf8.c"),
      "-lm",
      "-o",
      QUAD_DUMPER_BIN,
    ],
    { cwd: ROOT, encoding: "utf8" },
  );
  if (res.status !== 0) throw new Error(`quad dumper compile failed:\n${res.stderr}`);
}

// Codepoints que a tabela de kerning cobre: ASCII 32-126. A medida e o desenho tratam todo outro codepoint pelo ASCII
// TRANSLITERADO (text/translit.ts: e com acento -> e), entao o kerning de um acento e o da letra base nos dois lados.
// Avancos alem do ASCII: Latin-1 (160..255) e os extras do atlas, nesta ORDEM (text/translit.ts, fontExtraAdvanceSlot). Entram em
// `advances` depois dos 95 do ASCII: o desenho usa o avanco do proprio glifo do atlas, entao a medida tambem (cursor do campo de senha).
const EXTRA_ADVANCE_CODEPOINTS = fontExtraAdvanceCodepoints();
const KERN_CODEPOINTS: number[] = [];
for (let cp = 32; cp <= 126; cp += 1) KERN_CODEPOINTS.push(cp);
const KERN_TABLE_LENGTH = 128;

type KernClasses = {
  /** classe do codepoint como PRIMEIRO glifo do par (indexado por codepoint ASCII 0..127; 0 = sem ajuste) */
  first: number[];
  /** classe do codepoint como SEGUNDO glifo do par (indexado por codepoint ASCII 0..127; 0 = sem ajuste) */
  second: number[];
  columns: number;
  matrix: number[];
  nonZeroPairs: number;
};

type Metrics = {
  base: number;
  upem: number;
  ascentU: number;
  descentU: number;
  lineGapU: number;
  /** avanco em unidades de fonte por codepoint (ASCII e Latin-1) */
  adv: Map<number, number>;
  kern: KernClasses;
};

// Kerning por classes. Linhas (primeiro glifo) e colunas (segundo) identicas viram a mesma classe; a classe 0 e
// "zero". Lookup O(1): kernMatrix[kernFirst[a] * kernColumns + kernSecond[b]].
function buildKernClasses(kernOf: (a: number, b: number) => number): KernClasses {
  const cps = KERN_CODEPOINTS;
  const rowKey = (a: number): string => cps.map((b) => kernOf(a, b)).join(",");
  const colKey = (b: number): string => cps.map((a) => kernOf(a, b)).join(",");
  const first = new Array<number>(KERN_TABLE_LENGTH).fill(0);
  const second = new Array<number>(KERN_TABLE_LENGTH).fill(0);
  const rowClass = new Map<string, number>();
  const colClass = new Map<string, number>();
  const zeroKey = cps.map(() => 0).join(",");
  rowClass.set(zeroKey, 0);
  colClass.set(zeroKey, 0);
  const rowReps: number[] = [-1];
  const colReps: number[] = [-1];
  for (const a of cps) {
    const key = rowKey(a);
    let id = rowClass.get(key);
    if (id === undefined) {
      id = rowReps.length;
      rowClass.set(key, id);
      rowReps.push(a);
    }
    first[a] = id;
  }
  for (const b of cps) {
    const key = colKey(b);
    let id = colClass.get(key);
    if (id === undefined) {
      id = colReps.length;
      colClass.set(key, id);
      colReps.push(b);
    }
    second[b] = id;
  }
  const columns = colReps.length;
  const matrix: number[] = [];
  let nonZeroPairs = 0;
  for (let r = 0; r < rowReps.length; r += 1) {
    for (let c = 0; c < columns; c += 1) {
      matrix.push(r === 0 || c === 0 ? 0 : kernOf(rowReps[r]!, colReps[c]!));
    }
  }
  for (const a of cps) for (const b of cps) if (kernOf(a, b) !== 0) nonZeroPairs += 1;
  return { first, second, columns, matrix, nonZeroPairs };
}

function dump(fontPath: string): Metrics {
  if (!existsSync(fontPath)) throw new Error(`font not found: ${fontPath}`);
  const font = readTtf(new Uint8Array(readFileSync(fontPath)));
  const adv = new Map<number, number>();
  for (const cp of [...KERN_CODEPOINTS, ...EXTRA_ADVANCE_CODEPOINTS]) {
    const glyph = font.cmap.get(cp);
    if (glyph !== undefined) adv.set(cp, font.advances[glyph]!);
  }
  const kernOf = (a: number, b: number): number => {
    const ga = font.cmap.get(a);
    const gb = font.cmap.get(b);
    return ga === undefined || gb === undefined ? 0 : font.pairKern(ga, gb);
  };
  return {
    base: font.unitsPerEm,
    upem: font.unitsPerEm,
    ascentU: font.ascender,
    descentU: -font.descender,
    lineGapU: font.lineGap,
    adv,
    kern: buildKernClasses(kernOf),
  };
}

// ---------------------------------------------------------------------------
// Full glyph atlas (Phase C2): the exact stbtt bake the device performs at
// runtime (font_manager.c ntui_font_manager_load_path -> PackFontRanges at
// 48px into a 1024x1024 A8 bitmap; coverage ASCII 32-126 + Latin-1 0xA0-0xFF +
// kNtuiExtraCodepoints). Emitted as:
//   - font-atlas-<family>.a8.bin  raw A8 bitmap (width*height bytes)
//   - font-atlas-<family>.ts      per-glyph {u0,v0,u1,v1,offsetX,offsetY,width,height,advance}
// Values are the EXACT baked float32s (dumped as bit patterns, re-emitted as
// doubles that are exactly f32-valued) so the TS quad builder (text-quads.ts)
// reproduces ntui_text_build_vertices bit-identically.
// ---------------------------------------------------------------------------

type AtlasGlyphBits = {
  codepoint: number;
  // bit patterns (IEEE-754 binary32) in dumper order: u0 v0 u1 v1 adv offx offy w h
  bits: number[];
};

type AtlasDump = {
  family: string;
  baseBits: number;
  ascentBits: number;
  descentBits: number;
  width: number;
  height: number;
  glyphs: AtlasGlyphBits[];
};

function bitsToFloat(bits: number): number {
  const buffer = new ArrayBuffer(4);
  new Uint32Array(buffer)[0] = bits >>> 0;
  return new Float32Array(buffer)[0]!;
}

function floatToBits(value: number): number {
  const buffer = new ArrayBuffer(4);
  new Float32Array(buffer)[0] = Math.fround(value);
  return new Uint32Array(buffer)[0]!;
}

function parseAtlasDump(stdout: string): AtlasDump {
  const dump: AtlasDump = { family: "", baseBits: 0, ascentBits: 0, descentBits: 0, width: 0, height: 0, glyphs: [] };
  for (const line of stdout.split("\n")) {
    const meta = /^ATLAS family=(\S+) base=([0-9a-f]{8}) ascent=([0-9a-f]{8}) descent=([0-9a-f]{8}) width=(\d+) height=(\d+) glyphs=(\d+)$/.exec(line);
    if (meta) {
      dump.family = meta[1]!;
      dump.baseBits = parseInt(meta[2]!, 16);
      dump.ascentBits = parseInt(meta[3]!, 16);
      dump.descentBits = parseInt(meta[4]!, 16);
      dump.width = Number(meta[5]);
      dump.height = Number(meta[6]);
      continue;
    }
    const glyph = /^GLYPH (\d+)((?: [0-9a-f]{8}){9})$/.exec(line);
    if (glyph) {
      dump.glyphs.push({
        codepoint: Number(glyph[1]),
        bits: glyph[2]!.trim().split(" ").map((h) => parseInt(h, 16)),
      });
    }
  }
  if (dump.width === 0 || dump.glyphs.length === 0) throw new Error("atlas dump parse failed");
  return dump;
}

// Defaults do dumper C (scripts/generate/text-quad-dumper.c): 48px em 1024x1024.
const DUMPER_DEFAULT_BASE_PX = 48;
const DUMPER_DEFAULT_ATLAS_DIM = 1024;

function dumpAtlas(fontPath: string, bitmapOut: string, basePx?: number, atlasDim?: number): AtlasDump {
  const args = ["atlas", fontPath, bitmapOut];
  // Os dois argumentos sao posicionais no dumper, entao qualquer um dos dois
  // exige passar o par. Antes `atlasDim` sozinho era silenciosamente ignorado.
  if (basePx !== undefined || atlasDim !== undefined) {
    args.push(String(basePx ?? DUMPER_DEFAULT_BASE_PX), String(atlasDim ?? DUMPER_DEFAULT_ATLAS_DIM));
  }
  const res = spawnSync(QUAD_DUMPER_BIN, args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (res.status !== 0) throw new Error(`atlas dump failed for ${fontPath}:\n${res.stderr}`);
  return parseAtlasDump(res.stdout ?? "");
}

function dumpFrozenAtlas(): AtlasDump {
  const res = spawnSync(QUAD_DUMPER_BIN, ["frozen"], { cwd: ROOT, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  if (res.status !== 0) throw new Error(`frozen atlas dump failed:\n${res.stderr}`);
  return parseAtlasDump(res.stdout ?? "");
}

// Exact float32 -> source literal. The f32 value is exactly representable as a
// double, so String() round-trips: Number(literal) === the f32-valued double and
// Math.fround(Number(literal)) has the original bit pattern. Asserted below.
function exactFloatLiteral(bits: number): string {
  const value = bitsToFloat(bits);
  const literal = String(value);
  if (floatToBits(Number(literal)) !== (bits >>> 0)) {
    throw new Error(`float literal round-trip failed for bits ${bits.toString(16)}`);
  }
  return literal;
}

function atlasConstNameFor(family: string): string {
  return "FONT_ATLAS_" + family.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
}

function emitAtlasTs(family: string, dump: AtlasDump, binName: string): string {
  const lines: string[] = [];
  lines.push("// AUTO-GENERATED by scripts/generate/gen-font-metrics.ts — do not edit by hand.");
  lines.push("// Full glyph atlas from the SAME stbtt bake every device host performs at runtime");
  lines.push("// (font_manager.c ntui_font_manager_load_path: PackFontRanges @48px into 1024x1024 A8).");
  lines.push(`// Raw A8 bitmap: ./${binName} (atlasWidth*atlasHeight bytes).`);
  lines.push("// All floats are the EXACT baked float32 values (as f32-valued doubles, no");
  lines.push("// requantization): the painter (box-tree/ink.ts) has the very numbers of the bake.");
  lines.push("");
  lines.push(`export const ${atlasConstNameFor(family)} = {`);
  lines.push(`  family: ${JSON.stringify(family)},`);
  lines.push(`  baseSizePx: ${exactFloatLiteral(dump.baseBits)},`);
  lines.push(`  ascentPx: ${exactFloatLiteral(dump.ascentBits)},`);
  lines.push(`  descentPx: ${exactFloatLiteral(dump.descentBits)},`);
  lines.push(`  atlasWidth: ${dump.width},`);
  lines.push(`  atlasHeight: ${dump.height},`);
  lines.push(`  glyphCount: ${dump.glyphs.length},`);
  lines.push("  // Flat table, stride 10 per glyph:");
  lines.push("  // [codepoint, u0, v0, u1, v1, offsetX, offsetY, width, height, advance]");
  lines.push("  // (advance in px at baseSizePx; advance/baseSizePx*1000 rounds to the");
  lines.push("  //  bundled-font-metrics milli-em table — asserted at generation time).");
  lines.push("  glyphs: [");
  for (const glyph of dump.glyphs) {
    // dumper order: u0 v0 u1 v1 adv offx offy w h -> table order u0 v0 u1 v1 offx offy w h adv
    const [u0, v0, u1, v1, adv, offx, offy, w, h] = glyph.bits as [number, number, number, number, number, number, number, number, number];
    const fields = [u0, v0, u1, v1, offx, offy, w, h, adv].map((bits) => exactFloatLiteral(bits));
    lines.push(`    ${glyph.codepoint}, ${fields.join(", ")},`);
  }
  lines.push("  ],");
  lines.push("};");
  lines.push("");
  return lines.join("\n");
}

// Consistency gate: the atlas advances and the milli-em measurement table must
// describe the same font — round(advance/base*unitsPerEm) == bundled advances entry (unidades de fonte).
function checkAtlasMatchesMetrics(family: string, dump: AtlasDump, m: Metrics): void {
  const base = bitsToFloat(dump.baseBits);
  for (const glyph of dump.glyphs) {
    if ((glyph.codepoint < 32 || glyph.codepoint > 126) && !m.adv.has(glyph.codepoint)) continue;
    const fromAtlas = Math.round((bitsToFloat(glyph.bits[4]!) / base) * m.upem);
    const fromMetrics = m.adv.get(glyph.codepoint) ?? 0;
    if (fromAtlas !== fromMetrics) {
      throw new Error(
        `[${family}] atlas/metrics advance divergence at cp ${glyph.codepoint}: atlas ${fromAtlas} != metrics ${fromMetrics}`,
      );
    }
  }
}

// CROSS-CHECK GATE vs the frozen generated header the hosts fall back to when no
// font asset is registered (generated/default_font_atlas.h). Finding (2026-07-11):
// the frozen header does NOT come from this stbtt bake path — it is a legacy
// cell-packed atlas (integer-quantized geometry, advance==width, offsetX==0,
// base 64px, 1104x498 — dimensions ntui_font_manager_bake_font can never produce)
// and it was baked from a DIFFERENT font: its space advance is 0.250 em
// (matches genuine Roboto, 0.2476) while the bundled TTF on disk is actually
// Noto Sans Regular (space 0.1909 em) shipped under the Roboto-Regular.ttf name.
// The authoritative rendering path — and what C1 made the JS engine measure with —
// is the runtime stbtt bake, so a mismatch here is EXPECTED and only reported.
function reportFrozenCrossCheck(dump: AtlasDump): void {
  const frozen = dumpFrozenAtlas();
  const frozenByCp = new Map(frozen.glyphs.map((g) => [g.codepoint, g.bits] as const));
  const fields = ["u0", "v0", "u1", "v1", "advance", "offsetX", "offsetY", "width", "height"];
  const exact = new Array(fields.length).fill(0);
  let emAdvanceMatches = 0;
  let compared = 0;
  const freshBase = bitsToFloat(dump.baseBits);
  const frozenBase = bitsToFloat(frozen.baseBits);
  for (const glyph of dump.glyphs) {
    const frozenBits = frozenByCp.get(glyph.codepoint);
    if (frozenBits === undefined) continue;
    compared += 1;
    for (let i = 0; i < fields.length; i += 1) if (glyph.bits[i] === frozenBits[i]) exact[i] += 1;
    const freshEm = Math.round((bitsToFloat(glyph.bits[4]!) / freshBase) * EM_SCALE);
    const frozenEm = Math.round((bitsToFloat(frozenBits[4]!) / frozenBase) * EM_SCALE);
    if (freshEm === frozenEm) emAdvanceMatches += 1;
  }
  console.log(`[gen-font-metrics] cross-check vs default_font_atlas.h (ASCII ${compared} cps):`);
  console.log(
    `[gen-font-metrics]   exact field matches: ${fields.map((f, i) => `${f}=${exact[i]}`).join(" ")}; milli-em advance matches=${emAdvanceMatches}`,
  );
  if (emAdvanceMatches !== compared) {
    console.log(
      "[gen-font-metrics]   MISMATCH (expected): frozen header is a legacy cell atlas from a different font/tool — see comment above reportFrozenCrossCheck.",
    );
  }
}

// Comparacao com o header congelado (legado) usa o milesimo de em so para o relatorio.
const EM_SCALE = 1000;

// Avancos, ascent/descent/lineGap e kerning ficam em UNIDADES DE FONTE (inteiros), com `baseSize` = unitsPerEm.
// Inteiros (nao floats) para o valor ser bit-identico no compilador, em todo host e em toda plataforma, e para o
// compilador AOT tratar os literais sem surpresa. width_px = sum(units) * fontSize / unitsPerEm.

function constNameFor(family: string): string {
  return "BUNDLED_" + family.toUpperCase().replace(/[^A-Z0-9]+/g, "_") + "_METRICS";
}

// Emit objects shaped like FallbackFontMetrics (fallback-metrics.ts) so the existing
// measurement code is reused verbatim — only the metrics object swaps.
function emitTs(entries: Array<{ family: string; aliases: string[]; m: Metrics }>): string {
  const lines: string[] = [];
  lines.push("// AUTO-GENERATED by scripts/generate/gen-font-metrics.ts — do not edit by hand.");
  lines.push("// Avancos em UNIDADES DE FONTE (hmtx, inteiros) e baseSize = unitsPerEm da fonte; width_px =");
  lines.push("// sum(advances + kerning) * fontSize / baseSize, arredondado para cima em 1/64 px (LayoutUnit do Blink).");
  lines.push("// Mesmo formato FallbackFontMetrics do motor.");
  lines.push("// ESCALA DE EM (CSS): ascent, descent e lineGap sao hhea em unidades de fonte. `font-size` e o em;");
  lines.push("// `line-height: normal` = round(ascent*size/base) + round(descent*size/base) + round(lineGap*size/base),");
  lines.push("// como o Blink.");
  lines.push("// KERNING (GPOS `kern`, latn/DFLT, o que o HarfBuzz do Chrome aplica por padrao): tabela por classes,");
  lines.push("// ajuste(a, b) = kernMatrix[kernFirst[a] * kernColumns + kernSecond[b]] para a, b ASCII < 128 (outro codepoint usa o ASCII transliterado);");
  lines.push("// classe 0 = sem ajuste. Valores em unidades de fonte.");
  lines.push("// `advances`: 95 do ASCII (32..126) e depois os de fora do ASCII (Latin-1 160..255 e os extras do atlas, text/translit.ts): a medida usa o avanco do PROPRIO glifo.");
  lines.push("");
  for (const e of entries) {
    const ascii: number[] = [];
    for (let cp = 32; cp <= 126; cp++) ascii.push(e.m.adv.get(cp) ?? 0);
    const avg = Math.round(ascii.reduce((a, b) => a + b, 0) / ascii.length);
    // Glifo ausente da fonte: -1, e o motor toma a letra emprestada do Roboto (`spareFace`).
    const extras = EXTRA_ADVANCE_CODEPOINTS.map((cp) => e.m.adv.get(cp) ?? -1);
    // CRITICAL: keep the EXACT field order/shape of FallbackFontMetrics (no extra
    // fields like aliases) — the runtime reads object fields by shape slot, so a
    // `useBundled ? bundled : default` selection of two different shapes would
    // read the wrong slot. CSS-family -> bundled mapping lives in fallback-metrics.ts.
    lines.push(`// CSS families served by this font: ${e.aliases.map((a) => a || "(default)").join(", ")}`);
    lines.push(`// kerning: ${e.m.kern.nonZeroPairs} pares nao nulos em ${e.m.kern.matrix.length / e.m.kern.columns} x ${e.m.kern.columns} classes`);
    lines.push(`export const ${constNameFor(e.family)} = {`);
    lines.push(`  family: ${JSON.stringify(e.family)},`);
    lines.push(`  baseSize: ${e.m.upem},`);
    lines.push(`  ascent: ${e.m.ascentU},`);
    lines.push(`  descent: ${e.m.descentU},`);
    lines.push(`  lineGap: ${e.m.lineGapU},`);
    lines.push(`  averageAdvance: ${avg},`);
    lines.push(`  advances: [${[...ascii, ...extras].join(", ")}],`);
    lines.push(`  kernFirst: [${e.m.kern.first.join(", ")}],`);
    lines.push(`  kernSecond: [${e.m.kern.second.join(", ")}],`);
    lines.push(`  kernColumns: ${e.m.kern.columns},`);
    lines.push(`  kernMatrix: [${e.m.kern.matrix.join(",")}],`);
    lines.push("};");
    lines.push("");
  }
  return lines.join("\n");
}

compileDumper();
const entries = FONTS.map((font) => ({ family: font.family, aliases: font.aliases, m: dump(font.path) }));
mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(TS_OUT, emitTs(entries));
for (const e of entries) {
  console.log(`[gen-font-metrics] ${e.family}: upem=${e.m.upem} ascent=${e.m.ascentU} glyphs=${e.m.adv.size} kernPairs=${e.m.kern.nonZeroPairs} kernClasses=${e.m.kern.matrix.length / e.m.kern.columns}x${e.m.kern.columns}`);
}
console.log(`[gen-font-metrics] wrote ${TS_OUT}`);

// Phase C2: full atlas emission + cross-checks.
compileQuadDumper();
for (let index = 0; index < FONTS.length; index += 1) {
  const font = FONTS[index]!;
  const slug = font.family.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const binName = `font-atlas-${slug}.a8.bin`;
  const binOut = resolve(OUT_DIR, binName);
  const atlasTsOut = resolve(OUT_DIR, `font-atlas-${slug}.ts`);
  const dumped = dumpAtlas(font.path, binOut, font.basePx, font.atlasDim), known = entries[index]!.m.adv;
  // A point the font does not have comes out of the bake without ink: left out, it is drawn and measured as '?'.
  const atlasDump = { ...dumped, glyphs: dumped.glyphs.filter((one) => known.has(one.codepoint)) };
  const lost = EXTRA_ADVANCE_CODEPOINTS.filter((cp) => known.has(cp) && !dumped.glyphs.some((one) => one.codepoint === cp));
  if (lost.length > 0) throw new Error(`[${font.family}] not in kNtuiExtraCodepoints (scripts/generate/text-oracle/font_manager.c): ${lost.map((cp) => cp.toString(16)).join(" ")}`);
  checkAtlasMatchesMetrics(font.family, atlasDump, entries[index]!.m);
  writeFileSync(atlasTsOut, emitAtlasTs(font.family, atlasDump, binName));
  console.log(
    `[gen-font-metrics] ${font.family}: atlas ${atlasDump.width}x${atlasDump.height} base=${bitsToFloat(atlasDump.baseBits)} glyphs=${atlasDump.glyphs.length}`,
  );
  console.log(`[gen-font-metrics] wrote ${atlasTsOut}`);
  console.log(`[gen-font-metrics] wrote ${binOut}`);
  if (index === 0) reportFrozenCrossCheck(atlasDump);
}
