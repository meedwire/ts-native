// Dados de uma fonte do app ja ASSADA (tempo de compilacao): medida + glifos + atlas A8 em base64. So tipos: o
// provider (`ts-native-ui-app/src/font-bake`) produz, o registro (`app-fonts.ts`) consome. Ver TS_NATIVE_UI_TEXT_FLOW.md.
import type { BundledFaceMetrics } from "./faces";

export interface AppFontBake {
  // Avancos/kerning em unidades de fonte (mesmo formato das faces embutidas); `family` e so um rotulo de diagnostico.
  metrics: BundledFaceMetrics;
  baseSizePx: number;
  ascentPx: number;
  descentPx: number;
  atlasWidth: number;
  atlasHeight: number;
  // Stride 10: [codepoint, u0, v0, u1, v1, offsetX, offsetY, width, height, advance] (advance em px no baseSizePx).
  glyphs: number[];
  // Atlas A8 (atlasWidth * atlasHeight) em RLE — triplas (zeros 0..255, cheios[255] 0..255, literais 0..255, bytes literais) — e depois
  // base64. ~73% do atlas sao zeros: a 48 px o Montserrat vai de 228 KB crus para ~85 KB RLE (~115 KB em base64). A
  // decodificacao so escreve os bytes nao nulos (a memoria destino ja vem zerada). Roda 1x por face, na 1a vez que o host pede.
  atlasRleBase64: string;
  // Glifos do conjunto padrao que o TTF nao tem e vieram do fallback (Roboto) / nao tinham fonte nenhuma.
  fallbackGlyphCount: number;
  missingGlyphCount: number;
}
