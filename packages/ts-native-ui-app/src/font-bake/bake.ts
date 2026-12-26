// Bakes ONE TTF into an `AppFontBake`: how wide each letter is and how close two of them stand, in units of the font, and the outline of
// each. The engine measures with the former and draws the latter at the size of the text (`ts-native-ui-engine/src/box-tree/outlines.ts`).
//
// An ASCII letter that the font does not have comes from the fallback (Roboto), in the units of the face: a text has only one face.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { packOutline } from "./outlines";
import { readTtf } from "./ttf-reader";
import type { TtfFont } from "./ttf-reader";
import type { AppFontBake } from "@meedwire/ts-native-ui-engine/text/app-font-types";
import type { BundledFaceMetrics } from "@meedwire/ts-native-ui-engine/text/faces";
import { fontExtraAdvanceCodepoints } from "@meedwire/ts-native-ui-engine/text/translit";

const KERN_TABLE_LENGTH = 128;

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
  /** TTF de fallback (glifo ausente); sem ele o glifo ausente fica sem desenho e com o avanco do espaco */
  readonly fallbackTtf?: Uint8Array;
  /** o fallback so cobre codepoints <= este valor (fixtures pequenas: 126 = so ASCII); padrao: todos */
  readonly fallbackMaxCodepoint?: number;
  /** nome curto da face, so para diagnostico */
  readonly label?: string;
};

function glyphForCodepoint(font: TtfFont, cp: number): number | undefined {
  const id = font.cmap.get(cp);
  return id === undefined || id === 0 ? undefined : id;
}

export function bakeAppFont(ttf: Uint8Array, options: BakeOptions = {}): AppFontBake {
  const font = readTtf(ttf), fallback = options.fallbackTtf === undefined ? null : readTtf(options.fallbackTtf), upem = font.unitsPerEm;
  // ASCII, and then the others that the engine knows, in the order of `fontExtraAdvanceCodepoints`.
  const points = [...Array.from({ length: 95 }, (_, i) => 32 + i), ...fontExtraAdvanceCodepoints()], advances: number[] = [];
  let outlines = "", fallbackCount = 0, missingCount = 0;
  for (const point of points) {
    const own = glyphForCodepoint(font, point), allowed = options.fallbackMaxCodepoint === undefined || point <= options.fallbackMaxCodepoint;
    const theirs = own === undefined && fallback !== null && allowed ? glyphForCodepoint(fallback, point) : undefined;
    if (own !== undefined) {
      advances.push(font.advances[own]!);
      outlines += packOutline(font.glyphOutline(own));
    } else if (fallback !== null && theirs !== undefined) {
      const scale = upem / fallback.unitsPerEm;
      advances.push(Math.round(fallback.advances[theirs]! * scale));
      outlines += packOutline(fallback.glyphOutline(theirs), scale);
      fallbackCount += 1;
    } else {
      // -1: the engine takes it from the default face (`spareFace`).
      advances.push(point > 126 ? -1 : Math.round(upem / 4));
      outlines += packOutline(null);
      missingCount += 1;
    }
  }
  // The digits of equal width (`tabular-nums`), when the font has them and the plain ones are not so already.
  const digits = Array.from({ length: 10 }, (_, d) => glyphForCodepoint(font, 48 + d) ?? 0), tabularAdvances: number[] = [];
  if (digits.every((g) => g !== 0) && digits.some((g) => font.advances[g] !== font.advances[digits[0]!])) {
    const even = digits.map(font.tabularGlyph);
    if (even.every((g) => font.advances[g] === font.advances[even[0]!])) {
      for (const g of even) {
        tabularAdvances.push(font.advances[g]!);
        outlines += packOutline(font.glyphOutline(g));
      }
    }
  }
  const averageAdvance = Math.round(advances.slice(0, 95).reduce((a, b) => a + b, 0) / 95);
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
      tabularAdvances,
      outlines,
    },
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

/** The fields of `BundledFaceMetrics`, in the order of the type. */
export function metricLines(m: BundledFaceMetrics): string[] {
  return [
    `family: ${JSON.stringify(m.family)},`, `baseSize: ${m.baseSize},`, `ascent: ${m.ascent},`, `descent: ${m.descent},`, `lineGap: ${m.lineGap},`, `averageAdvance: ${m.averageAdvance},`,
    `advances: ${appFontLiteral(m.advances)},`, `kernFirst: ${appFontLiteral(m.kernFirst)},`, `kernSecond: ${appFontLiteral(m.kernSecond)},`, `kernColumns: ${m.kernColumns},`,
    `kernMatrix: ${appFontLiteral(m.kernMatrix)},`, `tabularAdvances: ${appFontLiteral(m.tabularAdvances)},`, `outlines: ${JSON.stringify(m.outlines)},`,
  ];
}

/** Fonte TS de um modulo com a bake (dados puros, no formato nomeado e na ordem de campos dos tipos do motor). */
export function emitAppFontBakeModule(exportName: string, bake: AppFontBake, typesSpecifier: string): string {
  const lines: string[] = [];
  lines.push("// GERADO por font-bake (provider de fontes do app / scripts/generate/ui-font-bake.ts): nao edite.");
  lines.push(`import type { AppFontBake } from ${JSON.stringify(typesSpecifier)};`);
  lines.push("");
  lines.push(`export const ${exportName}: AppFontBake = {`);
  lines.push("  metrics: {");
  lines.push(...metricLines(bake.metrics).map((line) => `    ${line}`));
  lines.push("  },");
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
