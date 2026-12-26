// Gera as TTFs SINTETICAS de teste da fonte propria do app (`fixtures/assets/fonts/NtuiTest-*.ttf`).
//
// Fonte livre por construcao (nenhum desenho de terceiros: caixas e elipses geradas aqui) e feita para o contrato
// `measure == render`: larguras MUITO diferentes do Roboto, tinta conhecida (a caixa do glifo e exata), kerning GPOS
// de pares conhecidos, SEM os digitos 0-9 (para provar o fallback por glifo) e tres faces (400, 700 e italico).
//
//   bun run scripts/generate/gen-test-fonts.ts
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const OUT_DIR = resolve(ROOT, "fixtures/assets/fonts");

const UPEM = 1000;
const ASCENDER = 900;
const DESCENDER = -300;
const CAP = 720;
const X_HEIGHT = 520;

type Contour = { pts: Array<{ x: number; y: number; on: boolean }> };
type GlyphDef = { name: string; advance: number; contours: Contour[] };

class Writer {
  private bytes: number[] = [];
  u8(v: number): void { this.bytes.push(v & 0xff); }
  u16(v: number): void { this.bytes.push((v >> 8) & 0xff, v & 0xff); }
  i16(v: number): void { this.u16(v < 0 ? v + 0x10000 : v); }
  u32(v: number): void { this.bytes.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff); }
  tag(t: string): void { for (let i = 0; i < 4; i += 1) this.u8(t.charCodeAt(i)); }
  get length(): number { return this.bytes.length; }
  pad4(): void { while (this.bytes.length % 4 !== 0) this.u8(0); }
  append(other: Writer): void { for (const b of other.bytes) this.bytes.push(b); }
  data(): Uint8Array { return new Uint8Array(this.bytes); }
}

function box(x0: number, y0: number, x1: number, y1: number): Contour {
  // sentido horario no espaco da fonte (y para cima): preenchimento nao-zero
  return { pts: [{ x: x0, y: y0, on: true }, { x: x0, y: y1, on: true }, { x: x1, y: y1, on: true }, { x: x1, y: y0, on: true }] };
}

function ellipse(x0: number, y0: number, x1: number, y1: number): Contour {
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  // 4 pontos na curva (extremos) e 4 de controle nos cantos da caixa: uma curva quadratica por quadrante
  return {
    pts: [
      { x: cx, y: y0, on: true }, { x: x0, y: y0, on: false },
      { x: x0, y: cy, on: true }, { x: x0, y: y1, on: false },
      { x: cx, y: y1, on: true }, { x: x1, y: y1, on: false },
      { x: x1, y: cy, on: true }, { x: x1, y: y0, on: false },
    ],
  };
}

const NARROW = new Set("ilj.,'!:;");
const WIDE = new Set("mwMW");
const ROUND = new Set("oOcCeQGDs");

function baseAdvance(ch: string): number {
  if (ch === " ") return 600;
  if (ch === "-") return 700;
  if (NARROW.has(ch)) return 400;
  if (WIDE.has(ch)) return 1500;
  return 1000;
}

function glyphFor(ch: string, advance: number, slant: number): GlyphDef {
  const upper = ch >= "A" && ch <= "Z";
  const height = upper ? CAP : ch === "." || ch === "," ? 140 : ch === "-" ? 260 : X_HEIGHT;
  const bottom = ch === "-" ? 200 : 0;
  const x0 = 60 + slant;
  const x1 = advance - 60;
  const contours = ch === " " ? [] : [ROUND.has(ch) ? ellipse(x0, bottom, x1, height) : box(x0, bottom, x1, height)];
  // letras de haste (b d f h k l t e i j) ganham uma haste ate a altura de caixa alta: tinta diferente por glifo
  if ("bdfhklt".includes(ch)) contours.push(box(x0, bottom, x0 + 140, CAP));
  return { name: ch === " " ? "space" : ch, advance, contours };
}

type FaceSpec = { file: string; weight: number; italic: boolean; advanceDelta: number; slant: number; styleName: string };

const FACES: FaceSpec[] = [
  { file: "NtuiTest-Regular.ttf", weight: 400, italic: false, advanceDelta: 0, slant: 0, styleName: "Regular" },
  { file: "NtuiTest-Bold.ttf", weight: 700, italic: false, advanceDelta: 150, slant: 0, styleName: "Bold" },
  { file: "NtuiTest-Italic.ttf", weight: 400, italic: true, advanceDelta: -100, slant: 40, styleName: "Italic" },
];

// Pares com kerning (unidades de fonte): AV/VA/To/Ty/LT, o suficiente para somar kerning com valor conhecido.
const KERN_PAIRS: Array<[string, string, number]> = [
  ["A", "V", -120],
  ["V", "A", -120],
  ["T", "o", -200],
  ["T", "y", -160],
  ["L", "T", -140],
];

function buildFont(spec: FaceSpec): Uint8Array {
  // glifo 0 = .notdef (caixa), depois espaco + ASCII imprimivel SEM digitos
  const chars: string[] = [];
  for (let cp = 32; cp <= 126; cp += 1) {
    if (cp >= 48 && cp <= 57) continue;
    chars.push(String.fromCharCode(cp));
  }
  const glyphs: GlyphDef[] = [{ name: ".notdef", advance: 800, contours: [box(80, 0, 720, CAP)] }];
  for (const ch of chars) {
    glyphs.push(glyphFor(ch, ch === " " ? 600 + spec.advanceDelta / 2 : baseAdvance(ch) + spec.advanceDelta, spec.slant));
  }
  const glyphIdOf = new Map<string, number>(chars.map((ch, i) => [ch, i + 1] as const));

  // ---- glyf + loca (offsets longos) ----
  const glyf = new Writer();
  const offsets: number[] = [];
  let xMinAll = 0;
  let yMinAll = 0;
  let xMaxAll = 0;
  let yMaxAll = 0;
  for (const g of glyphs) {
    offsets.push(glyf.length);
    if (g.contours.length === 0) continue;
    const xs = g.contours.flatMap((c) => c.pts.map((p) => p.x));
    const ys = g.contours.flatMap((c) => c.pts.map((p) => p.y));
    const gx0 = Math.min(...xs);
    const gy0 = Math.min(...ys);
    const gx1 = Math.max(...xs);
    const gy1 = Math.max(...ys);
    xMinAll = Math.min(xMinAll, gx0);
    yMinAll = Math.min(yMinAll, gy0);
    xMaxAll = Math.max(xMaxAll, gx1);
    yMaxAll = Math.max(yMaxAll, gy1);
    glyf.i16(g.contours.length);
    glyf.i16(gx0);
    glyf.i16(gy0);
    glyf.i16(gx1);
    glyf.i16(gy1);
    let end = -1;
    for (const c of g.contours) {
      end += c.pts.length;
      glyf.u16(end);
    }
    glyf.u16(0); // instructionLength
    const pts = g.contours.flatMap((c) => c.pts);
    for (const p of pts) glyf.u8(p.on ? 0x01 : 0x00); // deltas int16 (sem bits de byte curto/repetido)
    let prevX = 0;
    for (const p of pts) { glyf.i16(p.x - prevX); prevX = p.x; }
    let prevY = 0;
    for (const p of pts) { glyf.i16(p.y - prevY); prevY = p.y; }
    glyf.pad4();
  }
  offsets.push(glyf.length);
  const loca = new Writer();
  for (const o of offsets) loca.u32(o);

  // ---- hmtx / hhea / maxp / head ----
  const hmtx = new Writer();
  for (const g of glyphs) {
    hmtx.u16(g.advance);
    hmtx.i16(g.contours.length === 0 ? 0 : 60);
  }
  const hhea = new Writer();
  hhea.u32(0x00010000);
  hhea.i16(ASCENDER);
  hhea.i16(DESCENDER);
  hhea.i16(0); // lineGap
  hhea.u16(Math.max(...glyphs.map((g) => g.advance)));
  hhea.i16(0); hhea.i16(0); hhea.i16(0); // minLSB, minRSB, xMaxExtent
  hhea.i16(1); hhea.i16(0); hhea.i16(0); // caretSlopeRise/Run/Offset
  hhea.i16(0); hhea.i16(0); hhea.i16(0); hhea.i16(0); // reservados
  hhea.i16(0); // metricDataFormat
  hhea.u16(glyphs.length); // numberOfHMetrics
  const maxp = new Writer();
  maxp.u32(0x00010000);
  maxp.u16(glyphs.length);
  for (let i = 0; i < 13; i += 1) maxp.u16(0);
  const head = new Writer();
  head.u32(0x00010000); head.u32(0x00010000); head.u32(0); head.u32(0x5f0f3cf5);
  head.u16(0x0003);
  head.u16(UPEM);
  head.u32(0); head.u32(0); head.u32(0); head.u32(0); // created/modified
  head.i16(xMinAll); head.i16(yMinAll); head.i16(xMaxAll); head.i16(yMaxAll);
  head.u16(spec.italic ? 2 : 0); // macStyle
  head.u16(8);
  head.i16(2);
  head.i16(1); // indexToLocFormat = long
  head.i16(0);

  // ---- cmap (formato 4, um segmento por codepoint: simples e correto) ----
  const codes = chars.map((ch) => ch.charCodeAt(0));
  const segCount = codes.length + 1;
  const cmap = new Writer();
  cmap.u16(0); cmap.u16(1); cmap.u16(3); cmap.u16(1); cmap.u32(12);
  const subtable = new Writer();
  subtable.u16(4);
  subtable.u16(16 + segCount * 8);
  subtable.u16(0);
  subtable.u16(segCount * 2);
  const searchRange = 2 * 2 ** Math.floor(Math.log2(segCount));
  subtable.u16(searchRange);
  subtable.u16(Math.floor(Math.log2(segCount)));
  subtable.u16(segCount * 2 - searchRange);
  for (const code of codes) subtable.u16(code);
  subtable.u16(0xffff);
  subtable.u16(0);
  for (const code of codes) subtable.u16(code);
  subtable.u16(0xffff);
  codes.forEach((code, i) => subtable.i16(i + 1 - code));
  subtable.i16(1);
  for (let i = 0; i < segCount; i += 1) subtable.u16(0);
  cmap.append(subtable);

  // ---- OS/2 (so usWeightClass interessa) ----
  const os2 = new Writer();
  os2.u16(3); os2.i16(600); os2.u16(spec.weight); os2.u16(5); os2.u16(0);
  for (let i = 0; i < 68; i += 1) os2.u8(0);

  // ---- GPOS: feature kern, script DFLT, PairPos formato 1 ----
  const bySecond = new Map<number, Array<[number, number]>>();
  for (const [a, b, value] of KERN_PAIRS) {
    const first = glyphIdOf.get(a)!;
    const list = bySecond.get(first) ?? [];
    list.push([glyphIdOf.get(b)!, value]);
    bySecond.set(first, list);
  }
  const firsts = [...bySecond.keys()].sort((x, y) => x - y);
  const gpos = new Writer();
  // cabecalho: version, scriptList, featureList, lookupList (offsets fixos abaixo)
  const scriptListOff = 10;
  const featureListOff = scriptListOff + 20;
  const lookupListOff = featureListOff + 14;
  gpos.u32(0x00010000); gpos.u16(scriptListOff); gpos.u16(featureListOff); gpos.u16(lookupListOff);
  // ScriptList: 1 script (DFLT) -> Script { defaultLangSys @4 } -> LangSys { 0, 0xFFFF, 1, [0] }
  gpos.u16(1); gpos.tag("DFLT"); gpos.u16(8);
  gpos.u16(4); gpos.u16(0); // Script: defaultLangSys, langSysCount
  gpos.u16(0); gpos.u16(0xffff); gpos.u16(1); gpos.u16(0);
  // FeatureList: 1 feature kern -> Feature { 0, 1, [0] }
  gpos.u16(1); gpos.tag("kern"); gpos.u16(8);
  gpos.u16(0); gpos.u16(1); gpos.u16(0);
  // LookupList: 1 lookup (tipo 2) -> 1 subtable PairPos formato 1
  gpos.u16(1); gpos.u16(4);
  gpos.u16(2); gpos.u16(0); gpos.u16(1); gpos.u16(8);
  const pairPos = new Writer();
  const coverageOff = 10 + firsts.length * 2;
  pairPos.u16(1); pairPos.u16(coverageOff); pairPos.u16(4); pairPos.u16(0); pairPos.u16(firsts.length);
  const sets = firsts.map((first) => bySecond.get(first)!.sort((x, y) => x[0] - y[0]));
  let setOffset = coverageOff + 4 + firsts.length * 2;
  const setOffsets: number[] = [];
  for (const set of sets) { setOffsets.push(setOffset); setOffset += 2 + set.length * 4; }
  for (const o of setOffsets) pairPos.u16(o);
  pairPos.u16(1); pairPos.u16(firsts.length);
  for (const first of firsts) pairPos.u16(first);
  for (const set of sets) { pairPos.u16(set.length); for (const [second, value] of set) { pairPos.u16(second); pairPos.i16(value); } }
  gpos.append(pairPos);

  const tables: Array<[string, Writer]> = [
    ["GPOS", gpos], ["OS/2", os2], ["cmap", cmap], ["glyf", glyf], ["head", head], ["hhea", hhea], ["hmtx", hmtx], ["loca", loca], ["maxp", maxp],
  ];
  const out = new Writer();
  out.u32(0x00010000);
  const numTables = tables.length;
  out.u16(numTables);
  const sr = 16 * 2 ** Math.floor(Math.log2(numTables));
  out.u16(sr); out.u16(Math.floor(Math.log2(numTables))); out.u16(numTables * 16 - sr);
  let offset = 12 + numTables * 16;
  const body = new Writer();
  for (const [tag, table] of tables) {
    table.pad4();
    out.tag(tag); out.u32(0); out.u32(offset); out.u32(table.length);
    body.append(table);
    offset += table.length;
  }
  out.append(body);
  return out.data();
}

mkdirSync(OUT_DIR, { recursive: true });
for (const spec of FACES) {
  const bytes = buildFont(spec);
  writeFileSync(resolve(OUT_DIR, spec.file), bytes);
  console.log(`[gen-test-fonts] ${spec.file}: ${bytes.length} B`);
}
