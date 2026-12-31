// Leitor mínimo de TTF para o gerador de métricas: unitsPerEm, avanços exatos (unidades de fonte),
// cmap (formatos 4 e 12) e o ajuste de par de glifos do recurso `kern` (GPOS PairPos 1 e 2, tabela `kern` legada).
//
// Reproduz o que o HarfBuzz (Chrome) aplica por padrão em texto latino (`font-kerning: auto`): percorre os
// lookups da feature `kern` do script `latn` (senão `DFLT`), língua padrão, na ordem do LookupList; em cada lookup
// vale o PRIMEIRO subtable cuja cobertura inclui o primeiro glifo (formato 1: só se o par existe; formato 2: sempre),
// e o ajuste é o XAdvance do valor do primeiro glifo (mais o do segundo, que as fontes embutidas não usam).
// Lookups de extensão (tipo 9) são desembrulhados. Só ajuste de avanço horizontal é lido.

export type TtfFont = {
  readonly unitsPerEm: number;
  readonly numGlyphs: number;
  readonly ascender: number;
  readonly descender: number;
  readonly lineGap: number;
  /** codepoint -> glyph id */
  readonly cmap: Map<number, number>;
  /** glyph id -> avanço em unidades de fonte */
  readonly advances: number[];
  /** ajuste de avanço do par (unidades de fonte); 0 quando não há ajuste */
  readonly pairKern: (leftGlyph: number, rightGlyph: number) => number;
  /** glifo que o recurso `tnum` põe no lugar deste (o mesmo quando não há troca) */
  readonly tabularGlyph: (glyph: number) => number;
  /** The words of ASCII letters that the font shows as one drawing (GSUB type 4) and its glyph. `required`: by `rlig`, that CSS does not turn off. */
  readonly ligatures: () => { required: boolean; words: Map<string, number> };
  readonly hasGpos: boolean;
  readonly hasKernTable: boolean;
  /** OS/2 usWeightClass (0 quando a fonte nao tem OS/2) */
  readonly weightClass: number;
  /** contorno do glifo em unidades de fonte (y para cima); null = glifo vazio (espaco) */
  readonly glyphOutline: (glyphId: number) => GlyphOutline | null;
};

/** Contorno: cada contorno e uma lista de pontos; `on` marca ponto na curva (true) ou de controle quadratico (false). */
export type GlyphContour = { readonly x: number[]; readonly y: number[]; readonly on: boolean[] };
export type GlyphOutline = { readonly contours: GlyphContour[]; readonly xMin: number; readonly yMin: number; readonly xMax: number; readonly yMax: number };

type Cursor = { view: DataView; base: number };

const u16 = (c: Cursor, off: number): number => c.view.getUint16(c.base + off);
const i16 = (c: Cursor, off: number): number => c.view.getInt16(c.base + off);
const u32 = (c: Cursor, off: number): number => c.view.getUint32(c.base + off);
const at = (c: Cursor, off: number): Cursor => ({ view: c.view, base: c.base + off });

function tableDirectory(view: DataView): Map<string, number> {
  const tables = new Map<string, number>();
  const count = view.getUint16(4);
  for (let i = 0; i < count; i += 1) {
    const rec = 12 + i * 16;
    let tag = "";
    for (let k = 0; k < 4; k += 1) tag += String.fromCharCode(view.getUint8(rec + k));
    tables.set(tag, view.getUint32(rec + 8));
  }
  return tables;
}

function coverageGlyphs(c: Cursor): Map<number, number> {
  const out = new Map<number, number>();
  const format = u16(c, 0);
  if (format === 1) {
    const n = u16(c, 2);
    for (let i = 0; i < n; i += 1) out.set(u16(c, 4 + i * 2), i);
  } else {
    const n = u16(c, 2);
    for (let i = 0; i < n; i += 1) {
      const start = u16(c, 4 + i * 6);
      const end = u16(c, 6 + i * 6);
      const startIndex = u16(c, 8 + i * 6);
      for (let g = start; g <= end; g += 1) out.set(g, startIndex + (g - start));
    }
  }
  return out;
}

function classDef(c: Cursor): Map<number, number> {
  const out = new Map<number, number>();
  const format = u16(c, 0);
  if (format === 1) {
    const start = u16(c, 2);
    const n = u16(c, 4);
    for (let i = 0; i < n; i += 1) out.set(start + i, u16(c, 6 + i * 2));
  } else {
    const n = u16(c, 2);
    for (let i = 0; i < n; i += 1) {
      const start = u16(c, 4 + i * 6);
      const end = u16(c, 6 + i * 6);
      const cls = u16(c, 8 + i * 6);
      for (let g = start; g <= end; g += 1) out.set(g, cls);
    }
  }
  return out;
}

function valueRecordSize(format: number): number {
  let n = 0;
  for (let bit = 0; bit < 8; bit += 1) if ((format & (1 << bit)) !== 0) n += 1;
  return n * 2;
}

/** XAdvance (bit 0x4) do ValueRecord, ou 0. */
function readXAdvance(c: Cursor, off: number, format: number): number {
  if ((format & 0x4) === 0) return 0;
  let skip = 0;
  if ((format & 0x1) !== 0) skip += 1;
  if ((format & 0x2) !== 0) skip += 1;
  return i16(c, off + skip * 2);
}

type PairSubtable = (left: number, right: number) => { applies: boolean; value: number };

function parsePairSubtable(c: Cursor): PairSubtable | null {
  const format = u16(c, 0);
  const coverage = coverageGlyphs(at(c, u16(c, 2)));
  const valueFormat1 = u16(c, 4);
  const valueFormat2 = u16(c, 6);
  const size1 = valueRecordSize(valueFormat1);
  const size2 = valueRecordSize(valueFormat2);
  if (format === 1) {
    const pairSetCount = u16(c, 8);
    const sets = new Map<number, Map<number, number>>();
    for (const [glyph, index] of coverage) {
      if (index >= pairSetCount) continue;
      const set = at(c, u16(c, 10 + index * 2));
      const n = u16(set, 0);
      const stride = 2 + size1 + size2;
      const pairs = new Map<number, number>();
      for (let i = 0; i < n; i += 1) {
        const off = 2 + i * stride;
        const second = u16(set, off);
        if (!pairs.has(second)) pairs.set(second, readXAdvance(set, off + 2, valueFormat1));
      }
      sets.set(glyph, pairs);
    }
    return (left, right) => {
      const pairs = sets.get(left);
      if (pairs === undefined) return { applies: false, value: 0 };
      const value = pairs.get(right);
      return value === undefined ? { applies: false, value: 0 } : { applies: true, value };
    };
  }
  if (format === 2) {
    const class1 = classDef(at(c, u16(c, 8)));
    const class2 = classDef(at(c, u16(c, 10)));
    const class1Count = u16(c, 12);
    const class2Count = u16(c, 14);
    const stride = size1 + size2;
    return (left, right) => {
      if (!coverage.has(left)) return { applies: false, value: 0 };
      const a = class1.get(left) ?? 0;
      const b = class2.get(right) ?? 0;
      if (a >= class1Count || b >= class2Count) return { applies: true, value: 0 };
      const off = 16 + (a * class2Count + b) * stride;
      return { applies: true, value: readXAdvance(c, off, valueFormat1) };
    };
  }
  return null;
}

/** As lookups de um recurso do script `latn` (senão `DFLT`), língua padrão, na ordem do LookupList; vale para GPOS e GSUB. */
function featureLookups(gpos: Cursor, wanted: string): Cursor[] {
  const scriptList = at(gpos, u16(gpos, 4));
  const featureList = at(gpos, u16(gpos, 6));
  const lookupList = at(gpos, u16(gpos, 8));
  // script latn, senão DFLT; língua padrão (+ features requeridas e as listadas).
  const scriptCount = u16(scriptList, 0);
  let scriptOff = -1;
  let dfltOff = -1;
  for (let i = 0; i < scriptCount; i += 1) {
    let tag = "";
    for (let k = 0; k < 4; k += 1) tag += String.fromCharCode(scriptList.view.getUint8(scriptList.base + 2 + i * 6 + k));
    const off = u16(scriptList, 2 + i * 6 + 4);
    if (tag === "latn") scriptOff = off;
    if (tag === "DFLT") dfltOff = off;
  }
  const chosen = scriptOff >= 0 ? scriptOff : dfltOff;
  if (chosen < 0) return [];
  const script = at(scriptList, chosen);
  const defaultLangSys = u16(script, 0);
  if (defaultLangSys === 0) return [];
  const langSys = at(script, defaultLangSys);
  const featureIndexes: number[] = [];
  const required = u16(langSys, 2);
  if (required !== 0xffff) featureIndexes.push(required);
  const featureCount = u16(langSys, 4);
  for (let i = 0; i < featureCount; i += 1) featureIndexes.push(u16(langSys, 6 + i * 2));
  const lookupIndexes = new Set<number>();
  for (const fi of featureIndexes) {
    let tag = "";
    for (let k = 0; k < 4; k += 1) tag += String.fromCharCode(featureList.view.getUint8(featureList.base + 2 + fi * 6 + k));
    if (tag !== wanted) continue;
    const feature = at(featureList, u16(featureList, 2 + fi * 6 + 4));
    const n = u16(feature, 2);
    for (let i = 0; i < n; i += 1) lookupIndexes.add(u16(feature, 4 + i * 2));
  }
  return [...lookupIndexes].sort((a, b) => a - b).map((li) => at(lookupList, u16(lookupList, 2 + li * 2)));
}

/** As trocas de um glifo por outro (GSUB tipo 1) de um recurso, por exemplo `tnum`. */
function parseSingles(gsub: Cursor, wanted: string): (glyph: number) => number {
  const lookups: Map<number, number>[] = [];
  for (const lookup of featureLookups(gsub, wanted)) {
    const swaps = new Map<number, number>();
    for (let i = 0; i < u16(lookup, 4); i += 1) {
      let sub = at(lookup, u16(lookup, 6 + i * 2));
      let type = u16(lookup, 0);
      if (type === 7) {
        type = u16(sub, 2);
        sub = at(sub, u32(sub, 4));
      }
      if (type !== 1) continue;
      const format = u16(sub, 0);
      for (const [glyph, index] of coverageGlyphs(at(sub, u16(sub, 2)))) {
        if (!swaps.has(glyph)) swaps.set(glyph, format === 1 ? (glyph + i16(sub, 4)) & 0xffff : u16(sub, 6 + index * 2));
      }
    }
    lookups.push(swaps);
  }
  return (glyph) => lookups.reduce((now, swaps) => swaps.get(now) ?? now, glyph);
}

/** The ligatures of a feature whose letters are all of names of icons: ASCII letters, digits, `_` and `-`. */
function parseLigatures(gsub: Cursor, wanted: string, cmap: ReadonlyMap<number, number>): Map<string, number> {
  const letters = new Map<number, string>(), out = new Map<string, number>();
  for (const letter of "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-") {
    const glyph = cmap.get(letter.codePointAt(0)!);
    if (glyph !== undefined && glyph !== 0) letters.set(glyph, letter);
  }
  for (const lookup of featureLookups(gsub, wanted)) for (let i = 0; i < u16(lookup, 4); i += 1) {
    let sub = at(lookup, u16(lookup, 6 + i * 2)), type = u16(lookup, 0);
    if (type === 7) { type = u16(sub, 2); sub = at(sub, u32(sub, 4)); }
    if (type !== 4) continue;
    for (const [glyph, index] of coverageGlyphs(at(sub, u16(sub, 2)))) {
      const first = letters.get(glyph), set = at(sub, u16(sub, 6 + index * 2));
      if (first === undefined) continue;
      const before: string[] = [];
      for (let k = 0; k < u16(set, 0); k += 1) {
        const one = at(set, u16(set, 2 + k * 2));
        let word: string | undefined = first;
        for (let c = 1; c < u16(one, 2) && word !== undefined; c += 1) { const next = letters.get(u16(one, 2 + c * 2)); word = next === undefined ? undefined : word + next; }
        // The first of the list that fits is the one that is shown: what begins as another before it never is.
        if (word === undefined || before.some((known) => word!.startsWith(known))) continue;
        before.push(word);
        if (!out.has(word)) out.set(word, u16(one, 0));
      }
    }
  }
  return out;
}

function parseGposKern(gpos: Cursor): PairSubtable[][] {
  const lookups: PairSubtable[][] = [];
  for (const lookup of featureLookups(gpos, "kern")) {
    const lookupType = u16(lookup, 0);
    const subCount = u16(lookup, 4);
    const subs: PairSubtable[] = [];
    for (let i = 0; i < subCount; i += 1) {
      let sub = at(lookup, u16(lookup, 6 + i * 2));
      let type = lookupType;
      if (type === 9) {
        type = u16(sub, 2);
        sub = at(sub, u32(sub, 4));
      }
      if (type !== 2) continue;
      const parsed = parsePairSubtable(sub);
      if (parsed !== null) subs.push(parsed);
    }
    lookups.push(subs);
  }
  return lookups;
}

/** Tabela `kern` legada (formato 0), usada só se a fonte não tem GPOS kern. */
function parseLegacyKern(view: DataView, base: number): Map<number, number> {
  const out = new Map<number, number>();
  const c: Cursor = { view, base };
  const version = u16(c, 0);
  if (version !== 0) return out;
  const nTables = u16(c, 2);
  let off = 4;
  for (let t = 0; t < nTables; t += 1) {
    const length = u16(c, off + 2);
    const coverage = u16(c, off + 4);
    if ((coverage >> 8) === 0) {
      const nPairs = u16(c, off + 6);
      for (let i = 0; i < nPairs; i += 1) {
        const p = off + 14 + i * 6;
        out.set(u16(c, p) * 65536 + u16(c, p + 2), i16(c, p + 4));
      }
    }
    off += length;
  }
  return out;
}

export function readTtf(bytes: Uint8Array): TtfFont {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = tableDirectory(view);
  const need = (tag: string): number => {
    const off = tables.get(tag);
    if (off === undefined) throw new Error(`TTF sem tabela ${tag}`);
    return off;
  };
  const head: Cursor = { view, base: need("head") };
  const unitsPerEm = u16(head, 18);
  const hhea: Cursor = { view, base: need("hhea") };
  const ascender = i16(hhea, 4);
  const descender = i16(hhea, 6);
  const lineGap = i16(hhea, 8);
  const numHMetrics = u16(hhea, 34);
  const maxp: Cursor = { view, base: need("maxp") };
  const numGlyphs = u16(maxp, 4);
  const hmtx = need("hmtx");
  const advances: number[] = [];
  for (let g = 0; g < numGlyphs; g += 1) {
    const idx = g < numHMetrics ? g : numHMetrics - 1;
    advances.push(view.getUint16(hmtx + idx * 4));
  }
  const cmap = new Map<number, number>();
  const cm: Cursor = { view, base: need("cmap") };
  const nTables = u16(cm, 2);
  let best: { off: number; rank: number } | null = null;
  for (let i = 0; i < nTables; i += 1) {
    const platform = u16(cm, 4 + i * 8);
    const encoding = u16(cm, 6 + i * 8);
    const off = u32(cm, 8 + i * 8);
    const fmt = u16(at(cm, off), 0);
    let rank = -1;
    if (platform === 3 && encoding === 10 && fmt === 12) rank = 4;
    else if (platform === 0 && fmt === 12) rank = 3;
    else if (platform === 3 && encoding === 1 && fmt === 4) rank = 2;
    else if (platform === 0 && fmt === 4) rank = 1;
    if (rank > (best?.rank ?? -1)) best = { off, rank };
  }
  if (best === null) throw new Error("TTF sem cmap suportado");
  const sub = at(cm, best.off);
  if (u16(sub, 0) === 12) {
    const nGroups = u32(sub, 12);
    for (let i = 0; i < nGroups; i += 1) {
      const start = u32(sub, 16 + i * 12);
      const end = u32(sub, 20 + i * 12);
      const startGlyph = u32(sub, 24 + i * 12);
      for (let cp = start; cp <= end; cp += 1) cmap.set(cp, startGlyph + (cp - start));
    }
  } else {
    const segX2 = u16(sub, 6);
    const segCount = segX2 / 2;
    const endBase = 14;
    const startBase = endBase + segX2 + 2;
    const deltaBase = startBase + segX2;
    const rangeBase = deltaBase + segX2;
    for (let s = 0; s < segCount; s += 1) {
      const end = u16(sub, endBase + s * 2);
      const start = u16(sub, startBase + s * 2);
      const delta = i16(sub, deltaBase + s * 2);
      const rangeOffset = u16(sub, rangeBase + s * 2);
      for (let cp = start; cp <= end && cp !== 0xffff; cp += 1) {
        let glyph = 0;
        if (rangeOffset === 0) glyph = (cp + delta) & 0xffff;
        else {
          const p = rangeBase + s * 2 + rangeOffset + (cp - start) * 2;
          const raw = u16(sub, p);
          glyph = raw === 0 ? 0 : (raw + delta) & 0xffff;
        }
        if (glyph !== 0) cmap.set(cp, glyph);
      }
    }
  }
  const gsubOff = tables.get("GSUB");
  const gposOff = tables.get("GPOS");
  const lookups = gposOff === undefined ? [] : parseGposKern({ view, base: gposOff });
  const kernOff = tables.get("kern");
  const legacy = kernOff === undefined || lookups.length > 0 ? new Map<number, number>() : parseLegacyKern(view, kernOff);
  const pairKern = (left: number, right: number): number => {
    let total = 0;
    for (const subs of lookups) {
      for (const sub of subs) {
        const r = sub(left, right);
        if (r.applies) {
          total += r.value;
          break;
        }
      }
    }
    if (lookups.length === 0) total += legacy.get(left * 65536 + right) ?? 0;
    return total;
  };
  const os2Off = tables.get("OS/2");
  const weightClass = os2Off === undefined ? 0 : view.getUint16(os2Off + 4);
  const glyphOutline = makeGlyphOutlineReader(view, tables, numGlyphs, i16(head, 50));
  return {
    unitsPerEm,
    numGlyphs,
    ascender,
    descender,
    lineGap,
    cmap,
    advances,
    pairKern,
    tabularGlyph: gsubOff === undefined ? (glyph) => glyph : parseSingles({ view, base: gsubOff }, "tnum"),
    ligatures: () => {
      if (gsubOff === undefined) return { required: false, words: new Map() };
      const gsub = { view, base: gsubOff }, required = parseLigatures(gsub, "rlig", cmap);
      return { required: required.size > 0, words: new Map([...parseLigatures(gsub, "liga", cmap), ...required]) };
    },
    hasGpos: lookups.length > 0,
    hasKernTable: kernOff !== undefined,
    weightClass,
    glyphOutline,
  };
}

// --- glyf: contornos simples e compostos (offsets XY, escala, 2x2; sem casamento de pontos) -------------------------

function makeGlyphOutlineReader(
  view: DataView,
  tables: Map<string, number>,
  numGlyphs: number,
  indexToLocFormat: number,
): (glyphId: number) => GlyphOutline | null {
  const locaOff = tables.get("loca");
  const glyfOff = tables.get("glyf");
  if (locaOff === undefined || glyfOff === undefined) return () => null;
  const glyphRange = (glyphId: number): { start: number; end: number } | null => {
    if (glyphId < 0 || glyphId >= numGlyphs) return null;
    const a = indexToLocFormat === 0 ? view.getUint16(locaOff + glyphId * 2) * 2 : view.getUint32(locaOff + glyphId * 4);
    const b = indexToLocFormat === 0 ? view.getUint16(locaOff + glyphId * 2 + 2) * 2 : view.getUint32(locaOff + glyphId * 4 + 4);
    return b > a ? { start: glyfOff + a, end: glyfOff + b } : null;
  };
  const read = (glyphId: number, depth: number): GlyphContour[] => {
    const range = glyphRange(glyphId);
    if (range === null || depth > 6) return [];
    const base = range.start;
    const numberOfContours = view.getInt16(base);
    if (numberOfContours >= 0) return readSimple(view, base, numberOfContours);
    // composto
    const out: GlyphContour[] = [];
    let p = base + 10;
    let more = true;
    while (more) {
      const flags = view.getUint16(p);
      const component = view.getUint16(p + 2);
      p += 4;
      let dx = 0;
      let dy = 0;
      if ((flags & 0x1) !== 0) {
        dx = view.getInt16(p);
        dy = view.getInt16(p + 2);
        p += 4;
      } else {
        dx = view.getInt8(p);
        dy = view.getInt8(p + 1);
        p += 2;
      }
      if ((flags & 0x2) === 0) {
        // argumentos sao indices de pontos (casamento de pontos): nao suportado, sem deslocamento
        dx = 0;
        dy = 0;
      }
      let a = 1;
      let b = 0;
      let c = 0;
      let d = 1;
      const f2dot14 = (off: number): number => view.getInt16(off) / 16384;
      if ((flags & 0x8) !== 0) {
        a = f2dot14(p);
        d = a;
        p += 2;
      } else if ((flags & 0x40) !== 0) {
        a = f2dot14(p);
        d = f2dot14(p + 2);
        p += 4;
      } else if ((flags & 0x80) !== 0) {
        a = f2dot14(p);
        b = f2dot14(p + 2);
        c = f2dot14(p + 4);
        d = f2dot14(p + 6);
        p += 8;
      }
      for (const contour of read(component, depth + 1)) {
        const xs: number[] = [];
        const ys: number[] = [];
        for (let i = 0; i < contour.x.length; i += 1) {
          const x = contour.x[i]!;
          const y = contour.y[i]!;
          xs.push(a * x + c * y + dx);
          ys.push(b * x + d * y + dy);
        }
        out.push({ x: xs, y: ys, on: contour.on });
      }
      more = (flags & 0x20) !== 0;
    }
    return out;
  };
  return (glyphId: number): GlyphOutline | null => {
    const contours = read(glyphId, 0);
    if (contours.length === 0) return null;
    let xMin = Infinity;
    let yMin = Infinity;
    let xMax = -Infinity;
    let yMax = -Infinity;
    for (const contour of contours) {
      for (let i = 0; i < contour.x.length; i += 1) {
        xMin = Math.min(xMin, contour.x[i]!);
        xMax = Math.max(xMax, contour.x[i]!);
        yMin = Math.min(yMin, contour.y[i]!);
        yMax = Math.max(yMax, contour.y[i]!);
      }
    }
    return { contours, xMin, yMin, xMax, yMax };
  };
}

function readSimple(view: DataView, base: number, numberOfContours: number): GlyphContour[] {
  let p = base + 10;
  const endPts: number[] = [];
  for (let i = 0; i < numberOfContours; i += 1) {
    endPts.push(view.getUint16(p));
    p += 2;
  }
  const numPoints = numberOfContours === 0 ? 0 : endPts[numberOfContours - 1]! + 1;
  const instructionLength = view.getUint16(p);
  p += 2 + instructionLength;
  const flags: number[] = [];
  while (flags.length < numPoints) {
    const flag = view.getUint8(p);
    p += 1;
    flags.push(flag);
    if ((flag & 0x8) !== 0) {
      let repeat = view.getUint8(p);
      p += 1;
      while (repeat > 0) {
        flags.push(flag);
        repeat -= 1;
      }
    }
  }
  const xs: number[] = [];
  let x = 0;
  for (let i = 0; i < numPoints; i += 1) {
    const flag = flags[i]!;
    if ((flag & 0x2) !== 0) {
      const delta = view.getUint8(p);
      p += 1;
      x += (flag & 0x10) !== 0 ? delta : -delta;
    } else if ((flag & 0x10) === 0) {
      x += view.getInt16(p);
      p += 2;
    }
    xs.push(x);
  }
  const ys: number[] = [];
  let y = 0;
  for (let i = 0; i < numPoints; i += 1) {
    const flag = flags[i]!;
    if ((flag & 0x4) !== 0) {
      const delta = view.getUint8(p);
      p += 1;
      y += (flag & 0x20) !== 0 ? delta : -delta;
    } else if ((flag & 0x20) === 0) {
      y += view.getInt16(p);
      p += 2;
    }
    ys.push(y);
  }
  const contours: GlyphContour[] = [];
  let first = 0;
  for (let c = 0; c < numberOfContours; c += 1) {
    const last = endPts[c]!;
    const cx: number[] = [];
    const cy: number[] = [];
    const on: boolean[] = [];
    for (let i = first; i <= last; i += 1) {
      cx.push(xs[i]!);
      cy.push(ys[i]!);
      on.push((flags[i]! & 0x1) !== 0);
    }
    contours.push({ x: cx, y: cy, on });
    first = last + 1;
  }
  return contours;
}
