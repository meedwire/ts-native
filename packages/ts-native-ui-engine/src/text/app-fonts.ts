// Registro das faces de fonte DO APP (`@font-face`): o app declara `src: url(assets/...ttf)` e as faces entram aqui com
// os dados ja ASSADOS em tempo de compilacao (`AppFontBake`: medida + contornos). Os ids 0 e 1 sao as
// faces embutidas (text/faces.ts); as do app comecam em 2, na ordem de registro.
//
// Casamento de face = CSS Fonts 4 §5.2: primeiro o ESTILO (italico pede italico/oblique; normal pede normal), depois o
// PESO (400 tenta 500, depois os menores, depois os maiores; 500 tenta 400 primeiro; < 400 desce antes de subir; > 500
// sobe antes de descer). NUNCA ha negrito sintetico: pedir 700 com so a face 400 devolve a 400 (o Chrome emboldeceria;
// ver KNOWN_ISSUES). Familia sem face registrada devolve -1 e o chamador cai nas faces embutidas.
import type { AppFontBake } from "./app-font-types";
import type { BundledFaceMetrics } from "./faces";

export const APP_FACE_FIRST_ID = 2;

interface AppFaceEntry {
  key: string;
  weight: number;
  italic: boolean;
  bake: AppFontBake;
}

const __ntui_app_faces: AppFaceEntry[] = [];
const __ntui_app_bake_paths: string[] = [];
const __ntui_app_bakes: AppFontBake[] = [];

// Mesma regra de `faceKey` (text/faces.ts): minusculo, sem espaco/hifen/tab ("Montserrat Alternates" -> "montserratalternates").
export function appFontFamilyKey(family: string): string {
  let out = "";
  let i = 0;
  while (i < family.length) {
    const code = family.charCodeAt(i);
    if (code >= 65 && code <= 90) out += String.fromCharCode(code + 32);
    else if (code !== 32 && code !== 45 && code !== 9) out += family.charAt(i);
    i += 1;
  }
  return out;
}

// Tabela caminho-do-asset -> dados assados. Quem conhece o TTF (o modulo gerado pelo provider no app compilado, a
// fixture, o preload do Bun) registra aqui ANTES de `registerFontAsset`; `@font-face` sem entrada aqui nao vira face.
export function registerAppFontBake(assetPath: string, bake: AppFontBake): void {
  let i = 0;
  while (i < __ntui_app_bake_paths.length) {
    if (__ntui_app_bake_paths[i] === assetPath) {
      __ntui_app_bakes[i] = bake;
      return;
    }
    i += 1;
  }
  __ntui_app_bake_paths.push(assetPath);
  __ntui_app_bakes.push(bake);
}

export function appFontBakeForPath(assetPath: string): AppFontBake | undefined {
  let i = 0;
  while (i < __ntui_app_bake_paths.length) {
    if (__ntui_app_bake_paths[i] === assetPath) return __ntui_app_bakes[i];
    i += 1;
  }
  return undefined;
}

let __ntui_app_cache_key = "";
let __ntui_app_cache_weight = -1;
let __ntui_app_cache_italic = false;
let __ntui_app_cache_result = -1;

// Registra (ou substitui) a face (familia, peso, estilo). Devolve o id da face (>= 8). `style` italic/oblique = italico.
export function registerAppFontFace(family: string, weight: number, style: string, bake: AppFontBake): number {
  const key = appFontFamilyKey(family);
  const italic = style === "italic" || style === "oblique";
  __ntui_app_cache_key = "";
  __ntui_app_cache_result = -1;
  let i = 0;
  while (i < __ntui_app_faces.length) {
    const face = __ntui_app_faces[i] as AppFaceEntry;
    if (face.key === key && face.weight === weight && face.italic === italic) {
      face.bake = bake;
      return APP_FACE_FIRST_ID + i;
    }
    i += 1;
  }
  __ntui_app_faces.push({ key, weight, italic, bake });
  return APP_FACE_FIRST_ID + __ntui_app_faces.length - 1;
}

export function appFaceCount(): number {
  return __ntui_app_faces.length;
}

export function appFaceBake(faceId: number): AppFontBake | undefined {
  const entry = __ntui_app_faces[faceId - APP_FACE_FIRST_ID];
  return entry === undefined ? undefined : entry.bake;
}

export function appFaceWeight(faceId: number): number {
  const entry = __ntui_app_faces[faceId - APP_FACE_FIRST_ID];
  return entry === undefined ? 400 : entry.weight;
}

export function appFaceMetrics(faceId: number): BundledFaceMetrics | undefined {
  const entry = __ntui_app_faces[faceId - APP_FACE_FIRST_ID];
  return entry === undefined ? undefined : entry.bake.metrics;
}

const NO_POINTS: readonly number[] = [];
export function appFacePoints(faceId: number): readonly number[] {
  const entry = __ntui_app_faces[faceId - APP_FACE_FIRST_ID];
  return entry === undefined ? NO_POINTS : entry.bake.points;
}

export function hasAppFontFamilyKey(key: string): boolean {
  let i = 0;
  while (i < __ntui_app_faces.length) {
    if ((__ntui_app_faces[i] as AppFaceEntry).key === key) return true;
    i += 1;
  }
  return false;
}

// Distancia de preferencia do peso `candidate` para o pedido `desired` (menor = melhor), pela ordem do §5.2.
function weightRank(desired: number, candidate: number): number {
  if (candidate === desired) return 0;
  if (desired >= 400 && desired <= 500) {
    if (candidate > desired && candidate <= 500) return candidate - desired;
    if (candidate < desired) return 1000 + (desired - candidate);
    return 2000 + (candidate - 500);
  }
  if (desired < 400) {
    if (candidate < desired) return desired - candidate;
    return 1000 + (candidate - desired);
  }
  if (candidate > desired) return candidate - desired;
  return 1000 + (desired - candidate);
}

// Id da face do app para (familia, peso, estilo), ou -1 se a familia nao tem face registrada.
export function resolveAppFaceId(key: string, weight: number, style: string): number {
  const italic = style === "italic" || style === "oblique";
  if (__ntui_app_cache_result !== -1 && __ntui_app_cache_weight === weight && __ntui_app_cache_italic === italic && __ntui_app_cache_key === key) {
    return __ntui_app_cache_result;
  }
  // 1) estilo: italico prefere faces italicas se a familia tiver; normal prefere faces normais se tiver.
  let hasStyle = false;
  let i = 0;
  while (i < __ntui_app_faces.length) {
    const face = __ntui_app_faces[i] as AppFaceEntry;
    if (face.key === key && face.italic === italic) hasStyle = true;
    i += 1;
  }
  // 2) peso, entre as faces do estilo escolhido.
  let best = -1;
  let bestRank = 1000000;
  let found = false;
  i = 0;
  while (i < __ntui_app_faces.length) {
    const face = __ntui_app_faces[i] as AppFaceEntry;
    if (face.key === key) {
      found = true;
      if (!hasStyle || face.italic === italic) {
        const rank = weightRank(weight, face.weight);
        if (rank < bestRank) {
          bestRank = rank;
          best = i;
        }
      }
    }
    i += 1;
  }
  const result = found && best >= 0 ? APP_FACE_FIRST_ID + best : -1;
  __ntui_app_cache_key = key;
  __ntui_app_cache_weight = weight;
  __ntui_app_cache_italic = italic;
  __ntui_app_cache_result = result;
  return result;
}
