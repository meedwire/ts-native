// Assa UM TTF do app numa `AppFontBake`: tabela de medida (avancos em unidades de fonte + kerning por classes, o
// formato de `BundledFaceMetrics`), tabela de glifos do atlas e os bytes do atlas A8. Medida e desenho saem da MESMA
// passada: o avanco em px de cada glifo e `unidades * basePx / unitsPerEm`, com as mesmas unidades inteiras que a
// tabela de medida soma (measure == render por construcao).
//
// Glifo que o TTF do app nao tem (dentre os codepoints do atlas padrao) vem do TTF de FALLBACK (Roboto) NA MESMA face,
// com o avanco convertido para as unidades inteiras da face: um run de texto continua com uma face so.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { readTtf } from "./ttf-reader";
import type { TtfFont } from "./ttf-reader";
import { rasterizeGlyph } from "./raster";
import type { GlyphBitmap } from "./raster";
import type { AppFontBake } from "@meedwire/ts-native-ui-engine/text/app-font-types";
import { TABULAR_DIGITS, fontExtraAdvanceCodepoints } from "@meedwire/ts-native-ui-engine/text/translit";

export const APP_FONT_BAKE_DEFAULT_BASE_PX = 48;
const ATLAS_PAD = 1;
const KERN_TABLE_LENGTH = 128;

/** ASCII, Latin-1 e extras (text/translit.ts): o conjunto que a medida e o desenho conhecem. */
export function appFontCodepoints(): number[] {
  const out: number[] = [];
  for (let cp = 32; cp <= 126; cp += 1) out.push(cp);
  return [...out, ...fontExtraAdvanceCodepoints()];
}

type KernClasses = { first: number[]; second: number[]; columns: number; matrix: number[]; nonZeroPairs: number };

// Linhas (primeiro glifo) e colunas (segundo) identicas viram a mesma classe; classe 0 = sem ajuste.
function buildKernClasses(kernOf: (a: number, b: number) => number): KernClasses {
  const cps: number[] = [];
  for (let cp = 32; cp <= 126; cp += 1) cps.push(cp);
  const rowKey = (a: number): string => cps.map((b) => kernOf(a, b)).join(",");
  const colKey = (b: number): string => cps.map((a) => kernOf(a, b)).join(",");
  const first = new Array<number>(KERN_TABLE_LENGTH).fill(0);
  const second = new Array<number>(KERN_TABLE_LENGTH).fill(0);
  const zeroKey = cps.map(() => 0).join(",");
  const rowClass = new Map<string, number>([[zeroKey, 0]]);
  const colClass = new Map<string, number>([[zeroKey, 0]]);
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
  for (let r = 0; r < rowReps.length; r += 1) {
    for (let c = 0; c < columns; c += 1) matrix.push(r === 0 || c === 0 ? 0 : kernOf(rowReps[r]!, colReps[c]!));
  }
  let nonZeroPairs = 0;
  for (const a of cps) for (const b of cps) if (kernOf(a, b) !== 0) nonZeroPairs += 1;
  return { first, second, columns, matrix, nonZeroPairs };
}

export type BakeOptions = {
  /** em, em px, em que os glifos sao rasterizados (o quad escala a partir dele) */
  readonly basePx?: number;
  /** TTF de fallback (glifo ausente); sem ele o glifo ausente fica sem desenho e com o avanco do espaco */
  readonly fallbackTtf?: Uint8Array;
  /** o fallback so cobre codepoints <= este valor (fixtures pequenas: 126 = so ASCII); padrao: todos */
  readonly fallbackMaxCodepoint?: number;
  /** nome curto da face, so para diagnostico */
  readonly label?: string;
};

type PlacedGlyph = {
  codepoint: number;
  bitmap: GlyphBitmap | null;
  advanceUnits: number;
  x: number;
  y: number;
};

function glyphForCodepoint(font: TtfFont, cp: number): number | undefined {
  const id = font.cmap.get(cp);
  return id === undefined || id === 0 ? undefined : id;
}

/** RLE em triplas: (zeros 0..255, cheios 0..255 [valor 255], literais 0..255, bytes literais). */
export function encodeAtlasRle(atlas: Uint8Array): number[] {
  const out: number[] = [];
  let i = 0;
  while (i < atlas.length) {
    let zeros = 0;
    while (i < atlas.length && atlas[i] === 0 && zeros < 255) { zeros += 1; i += 1; }
    let full = 0;
    while (i < atlas.length && atlas[i] === 255 && full < 255) { full += 1; i += 1; }
    const start = i;
    while (i < atlas.length && atlas[i] !== 0 && atlas[i] !== 255 && i - start < 255) i += 1;
    out.push(zeros, full, i - start);
    for (let k = start; k < i; k += 1) out.push(atlas[k]!);
  }
  return out;
}

/** Inverso de `encodeAtlasRle` (testes e ferramentas; o aparelho usa `app-font-atlas-device.ts`). */
export function decodeAtlasRle(rle: Uint8Array, length: number): Uint8Array {
  const out = new Uint8Array(length);
  let o = 0;
  let i = 0;
  while (i < rle.length) {
    o += rle[i]!;
    const full = rle[i + 1]!;
    const lits = rle[i + 2]!;
    i += 3;
    for (let k = 0; k < full; k += 1) { out[o] = 255; o += 1; }
    for (let k = 0; k < lits; k += 1) { out[o] = rle[i]!; o += 1; i += 1; }
  }
  return out;
}

export function bakeAppFont(ttf: Uint8Array, options: BakeOptions = {}): AppFontBake {
  const basePx = options.basePx ?? APP_FONT_BAKE_DEFAULT_BASE_PX;
  const font = readTtf(ttf);
  const fallback = options.fallbackTtf === undefined ? null : readTtf(options.fallbackTtf);
  const upem = font.unitsPerEm;
  const scale = basePx / upem;
  const codepoints = appFontCodepoints();
  const placed: PlacedGlyph[] = [];
  let fallbackCount = 0;
  let missingCount = 0;
  for (const cp of codepoints) {
    const own = glyphForCodepoint(font, cp);
    if (own !== undefined) {
      const outline = font.glyphOutline(own);
      placed.push({
        codepoint: cp,
        bitmap: outline === null ? null : rasterizeGlyph(outline, scale),
        advanceUnits: font.advances[own]!,
        x: 0,
        y: 0,
      });
      continue;
    }
    const fallbackAllowed = options.fallbackMaxCodepoint === undefined || cp <= options.fallbackMaxCodepoint;
    const foreign = fallback === null || !fallbackAllowed ? undefined : glyphForCodepoint(fallback, cp);
    if (fallback !== null && foreign !== undefined) {
      const outline = fallback.glyphOutline(foreign);
      // o glifo do fallback e rasterizado na ESCALA DE EM DA FACE (mesmo tamanho de em em px), nao na do fallback
      const foreignScale = basePx / fallback.unitsPerEm;
      placed.push({
        codepoint: cp,
        bitmap: outline === null ? null : rasterizeGlyph(outline, foreignScale),
        advanceUnits: Math.round((fallback.advances[foreign]! * upem) / fallback.unitsPerEm),
        x: 0,
        y: 0,
      });
      fallbackCount += 1;
      continue;
    }
    missingCount += 1;
    // Out of the tables: the engine takes it from the default face.
    if (cp > 126) continue;
    placed.push({ codepoint: cp, bitmap: null, advanceUnits: Math.round(upem / 4), x: 0, y: 0 });
  }

  // Os algarismos de largura igual (`tabular-nums`), quando a fonte os tem e o comum não é assim: os DEZ ÚLTIMOS da tabela.
  const digits = Array.from({ length: 10 }, (_, d) => glyphForCodepoint(font, 48 + d) ?? 0);
  if (digits.every((g) => g !== 0) && digits.some((g) => font.advances[g] !== font.advances[digits[0]!])) {
    const even = digits.map(font.tabularGlyph);
    if (even.every((g) => font.advances[g] === font.advances[even[0]!])) {
      even.forEach((g, d) => {
        const outline = font.glyphOutline(g);
        placed.push({ codepoint: TABULAR_DIGITS + d, bitmap: outline === null ? null : rasterizeGlyph(outline, scale), advanceUnits: font.advances[g]!, x: 0, y: 0 });
      });
    }
  }

  // --- empacotamento em prateleiras, mais alto primeiro; altura final recortada na tinta ---
  const inked = placed.filter((g) => g.bitmap !== null);
  let area = 0;
  let maxWidth = 0;
  for (const g of inked) {
    area += (g.bitmap!.width + ATLAS_PAD) * (g.bitmap!.height + ATLAS_PAD);
    maxWidth = Math.max(maxWidth, g.bitmap!.width + ATLAS_PAD * 2);
  }
  const atlasWidth = Math.max(maxWidth, Math.ceil(Math.sqrt(area * 1.12) / 4) * 4);
  const order = [...inked].sort((a, b) => b.bitmap!.height - a.bitmap!.height || a.codepoint - b.codepoint);
  let shelfX = 1;
  let shelfY = 1;
  let shelfHeight = 0;
  for (const g of order) {
    const bitmap = g.bitmap!;
    if (shelfX + bitmap.width + 1 > atlasWidth) {
      shelfX = 1;
      shelfY += shelfHeight + ATLAS_PAD;
      shelfHeight = 0;
    }
    g.x = shelfX;
    g.y = shelfY;
    shelfX += bitmap.width + ATLAS_PAD;
    shelfHeight = Math.max(shelfHeight, bitmap.height);
  }
  const atlasHeight = inked.length === 0 ? 4 : shelfY + shelfHeight + 1;
  const atlas = new Uint8Array(atlasWidth * atlasHeight);
  for (const g of inked) {
    const bitmap = g.bitmap!;
    for (let row = 0; row < bitmap.height; row += 1) {
      atlas.set(bitmap.pixels.subarray(row * bitmap.width, (row + 1) * bitmap.width), (g.y + row) * atlasWidth + g.x);
    }
  }

  // --- tabela de glifos (stride 10: cp, u0, v0, u1, v1, offsetX, offsetY, width, height, advance) ---
  const glyphs: number[] = [];
  for (const g of placed) {
    const bitmap = g.bitmap;
    const advancePx = (g.advanceUnits * basePx) / upem;
    if (bitmap === null) {
      glyphs.push(g.codepoint, 0, 0, 0, 0, 0, 0, 0, 0, advancePx);
    } else {
      glyphs.push(
        g.codepoint,
        g.x / atlasWidth,
        g.y / atlasHeight,
        (g.x + bitmap.width) / atlasWidth,
        (g.y + bitmap.height) / atlasHeight,
        bitmap.offsetX,
        bitmap.offsetY,
        bitmap.width,
        bitmap.height,
        advancePx,
      );
    }
  }

  // --- tabela de medida (ASCII 32..126, unidades de fonte) + kerning por classes ---
  const advances: number[] = [];
  const advanceOf = new Map(placed.map((g) => [g.codepoint, g.advanceUnits] as const));
  for (let cp = 32; cp <= 126; cp += 1) advances.push(advanceOf.get(cp) ?? Math.round(upem / 4));
  const averageAdvance = Math.round(advances.reduce((a, b) => a + b, 0) / advances.length);
  // Depois dos 95 do ASCII, o avanco do PROPRIO glifo de cada codepoint de fora do ASCII do atlas (ordem de `fontExtraAdvanceCodepoints`):
  // o desenho usa esse avanco, entao a medida tambem (marcador de senha U+2022, moedas, simbolos). Ausente: -1, e a letra vem de `spareFace`.
  for (const cp of fontExtraAdvanceCodepoints()) advances.push(advanceOf.get(cp) ?? -1);
  const kern = buildKernClasses((a, b) => {
    const ga = glyphForCodepoint(font, a);
    const gb = glyphForCodepoint(font, b);
    return ga === undefined || gb === undefined ? 0 : font.pairKern(ga, gb);
  });
  const digest = createHash("sha1").update(ttf).digest("hex").slice(0, 8);
  const label = (options.label ?? "font").toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return {
    metrics: {
      family: `app-${label}-${digest}`,
      baseSize: upem,
      ascent: font.ascender,
      descent: -font.descender,
      lineGap: font.lineGap,
      averageAdvance,
      advances,
      kernFirst: kern.first,
      kernSecond: kern.second,
      kernColumns: kern.columns,
      kernMatrix: kern.matrix,
    },
    baseSizePx: basePx,
    ascentPx: (font.ascender * basePx) / upem,
    descentPx: (-font.descender * basePx) / upem,
    atlasWidth,
    atlasHeight,
    glyphs,
    atlasRleBase64: Buffer.from(encodeAtlasRle(atlas)).toString("base64"),
    fallbackGlyphCount: fallbackCount,
    missingGlyphCount: missingCount,
  };
}

export function bakeAppFontFile(ttfPath: string, options: BakeOptions & { fallbackPath?: string } = {}): AppFontBake {
  const fallbackTtf = options.fallbackTtf ?? (options.fallbackPath === undefined ? undefined : new Uint8Array(readFileSync(options.fallbackPath)));
  return bakeAppFont(new Uint8Array(readFileSync(ttfPath)), { ...options, fallbackTtf });
}

function appFontLiteral(values: readonly number[]): string {
  return `[${values.join(",")}]`;
}

/** Fonte TS de um modulo com a bake (dados puros, no formato nomeado e na ordem de campos dos tipos do motor). */
export function emitAppFontBakeModule(exportName: string, bake: AppFontBake, typesSpecifier: string): string {
  const m = bake.metrics;
  const lines: string[] = [];
  lines.push("// GERADO por font-bake (provider de fontes do app / scripts/generate/ui-font-bake.ts): nao edite.");
  lines.push(`import type { AppFontBake } from ${JSON.stringify(typesSpecifier)};`);
  lines.push("");
  lines.push(`export const ${exportName}: AppFontBake = {`);
  lines.push("  metrics: {");
  lines.push(`    family: ${JSON.stringify(m.family)},`);
  lines.push(`    baseSize: ${m.baseSize},`);
  lines.push(`    ascent: ${m.ascent},`);
  lines.push(`    descent: ${m.descent},`);
  lines.push(`    lineGap: ${m.lineGap},`);
  lines.push(`    averageAdvance: ${m.averageAdvance},`);
  lines.push(`    advances: ${appFontLiteral(m.advances)},`);
  lines.push(`    kernFirst: ${appFontLiteral(m.kernFirst)},`);
  lines.push(`    kernSecond: ${appFontLiteral(m.kernSecond)},`);
  lines.push(`    kernColumns: ${m.kernColumns},`);
  lines.push(`    kernMatrix: ${appFontLiteral(m.kernMatrix)},`);
  lines.push("  },");
  lines.push(`  baseSizePx: ${bake.baseSizePx},`);
  lines.push(`  ascentPx: ${bake.ascentPx},`);
  lines.push(`  descentPx: ${bake.descentPx},`);
  lines.push(`  atlasWidth: ${bake.atlasWidth},`);
  lines.push(`  atlasHeight: ${bake.atlasHeight},`);
  lines.push(`  glyphs: ${appFontLiteral(bake.glyphs)},`);
  lines.push(`  atlasRleBase64: ${JSON.stringify(bake.atlasRleBase64)},`);
  lines.push(`  fallbackGlyphCount: ${bake.fallbackGlyphCount},`);
  lines.push(`  missingGlyphCount: ${bake.missingGlyphCount},`);
  lines.push("};");
  lines.push("");
  return lines.join("\n");
}

const FONTS = resolve(import.meta.dir, "../../fonts"), FALLBACK_REGULAR = resolve(FONTS, "Roboto-Regular.ttf"), FALLBACK_BOLD = resolve(FONTS, "Roboto-Bold.ttf");

/** TTF de fallback do glifo ausente: o Roboto embutido da familia padrao, regular ou bold pelo peso da face (>= 600). */
export function defaultFallbackFontPath(weight: number): string {
  return weight >= 600 ? FALLBACK_BOLD : FALLBACK_REGULAR;
}
