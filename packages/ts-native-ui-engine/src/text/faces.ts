// The two faces that come with the engine, Roboto regular and bold. Any other font is of the app, which declares it with `@font-face`
// (text/app-fonts.ts). One face per weight: no weight is ever drawn out of another.
//
// A face bundles the advances and the kerning, in units of the font, and the outline of each
// letter: measure and paint use the same table.
//
// resolveFontFaceId is the single resolver: `box-tree/styles.ts` turns the family and
// weight of a style into a faceId, and measure and paint both use that number.

import { BUNDLED_SANS_SERIF_METRICS, BUNDLED_SANS_SERIF_700_METRICS } from "./generated/bundled-font-metrics";
import { APP_FACE_FIRST_ID, appFaceCount, appFaceMetrics, appFaceWeight, resolveAppFaceId, hasAppFontFamilyKey } from "./app-fonts";

export interface BundledFaceMetrics {
  family: string;
  baseSize: number;
  ascent: number;
  descent: number;
  lineGap: number;
  averageAdvance: number;
  /** -1: the face does not have the letter (`spareFace` lends it) */
  advances: number[];
  kernFirst: number[];
  kernSecond: number[];
  kernColumns: number;
  kernMatrix: number[];
  /** The ten digits of equal width (`tabular-nums`), when the plain ones are not; none: the plain ones are, or the font has no others. */
  tabularAdvances: number[];
  /** The letters of `advances` and then those of `tabularAdvances`, as `box-tree/outlines.ts` reads them. */
  outlines: string;
}

export const FONT_FACE_SANS_SERIF = 0;
export const FONT_FACE_SANS_SERIF_700 = 1;

const FACES: BundledFaceMetrics[] = [BUNDLED_SANS_SERIF_METRICS, BUNDLED_SANS_SERIF_700_METRICS];

// The face with its digits of equal width is another one, with this bit: the same metrics and letters, but for ten.
export const TABULAR_FACE = 512;
export function tabularFace(face: number): number {
  return fontFaceMetrics(face).tabularAdvances.length > 0 ? face | TABULAR_FACE : face;
}

// And the one that shows the names of icons as one letter each (`icon-words.ts`).
export const WORD_FACE = 1024;

// The face that lends the letters FACE does not have: the default one, in the weight nearest to its own.
export function spareFace(face: number): number {
  const id = face & (TABULAR_FACE - 1);
  if (id >= APP_FACE_FIRST_ID) return appFaceWeight(id) >= 600 ? FONT_FACE_SANS_SERIF_700 : FONT_FACE_SANS_SERIF;
  return id;
}

export function fontFaceMetrics(id: number): BundledFaceMetrics {
  const faceId = id & (TABULAR_FACE - 1);
  if (faceId >= APP_FACE_FIRST_ID) {
    const appMetrics = appFaceMetrics(faceId);
    if (appMetrics !== undefined) return appMetrics;
  }
  const face = FACES[faceId];
  return face === undefined ? (FACES[0] as BundledFaceMetrics) : face;
}

const FACES_LOWER = "abcdefghijklmnopqrstuvwxyz";

// Memo de 3 slots (mesma estrutura do __ntui_web_normalize_family): a familia
// repete milhares de vezes por quadro, vem com espaco ("baloo 2"), e com 1
// slot a alternancia entre 2-3 familias debulhava o memo.
let faceKeyInA: string | undefined;
let faceKeyOutA = "";
let faceKeyInB: string | undefined;
let faceKeyOutB = "";
let faceKeyInC: string | undefined;
let faceKeyOutC = "";
let faceKeyVictim = 0;

// Lowercase and strip spaces/hyphens: "Baloo 2" / "baloo-2" / "Baloo2" -> "baloo2".
function faceKey(family: string): string {
  if (family === faceKeyInA) return faceKeyOutA;
  if (family === faceKeyInB) return faceKeyOutB;
  if (family === faceKeyInC) return faceKeyOutC;
  const out = faceKeyUncached(family);
  const victim = faceKeyVictim;
  if (victim === 0) {
    faceKeyInA = family;
    faceKeyOutA = out;
    faceKeyVictim = 1;
  } else if (victim === 1) {
    faceKeyInB = family;
    faceKeyOutB = out;
    faceKeyVictim = 2;
  } else {
    faceKeyInC = family;
    faceKeyOutC = out;
    faceKeyVictim = 0;
  }
  return out;
}

function faceKeyUncached(family: string): string {
  // Fast path: sem maiuscula/espaco/hifen a chave E o proprio input (o caso de
  // toda familia ja normalizada, que e o que chega aqui por visita). O laco de
  // reconstrucao custava 2,5 mil strcat/quadro.
  let scan = 0;
  while (scan < family.length) {
    const code = family.charCodeAt(scan);
    if ((code >= 65 && code <= 90) || code === 32 || code === 45 || code === 9) break;
    scan += 1;
  }
  if (scan === family.length) return family;
  let out = "";
  let i = 0;
  while (i < family.length) {
    const code = family.charCodeAt(i);
    if (code >= 65 && code <= 90) out += FACES_LOWER.charAt(code - 65);
    else if (code !== 32 && code !== 45 && code !== 9) out += family.charAt(i);
    i += 1;
  }
  return out;
}

// Familia padrao (sans-serif / roboto / qualquer familia desconhecida, que cai na face padrao):
// duas faces, regular e bold. Limiar 600: 400 e 500 ficam no regular, >= 600 vai para o
// bold (CSS: 600 "semibold" nao tem face propria e cai na mais proxima disponivel, a bold).
// Nao ha italico: font-style nao seleciona face.
export const FONT_WEIGHT_BOLD_THRESHOLD = 600;

// Whether the text can be in this family: one of the app, Roboto or a generic one, which is always some font.
export function hasFontFamily(family: string): boolean {
  const key = faceKey(family);
  return (appFaceCount() > 0 && hasAppFontFamilyKey(key)) || key === "roboto" || key === "sansserif" || key === "serif" || key === "monospace" || key === "systemui" || key === "cursive" || key === "fantasy";
}

// (family, weight, style) -> faceId. Faces do APP (`@font-face`, ids >= APP_FACE_FIRST_ID) vencem as embutidas com o mesmo nome; o
// casamento de peso/estilo delas segue o CSS Fonts 4 (text/app-fonts.ts). `fontStyle` so escolhe uma face italica
// DECLARADA; sem ela o italico continua sendo o oblique sintetico (mesma largura).
export function resolveFontFaceIdStyled(family: string, weight: number, fontStyle: string): number {
  const key = faceKey(family);
  if (appFaceCount() > 0) {
    const appFace = resolveAppFaceId(key, weight, fontStyle);
    if (appFace >= 0) return appFace;
  }
  return weight >= FONT_WEIGHT_BOLD_THRESHOLD ? FONT_FACE_SANS_SERIF_700 : FONT_FACE_SANS_SERIF;
}
