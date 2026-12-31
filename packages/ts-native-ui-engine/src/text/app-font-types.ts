// A font of the app, read when it is compiled. Only the type: `ts-native-ui-app/src/font-bake` makes it and `app-fonts.ts` registers it.
// See TS_NATIVE_UI_TEXT_FLOW.md.
import type { BundledFaceMetrics } from "./faces";

export interface AppFontBake {
  // The same as those of the faces that come with the engine; `family` is only a label.
  metrics: BundledFaceMetrics;
  // The points that only this font has, from 127 on and in order: icons that the app names, or a `unicode-range`. They come in `advances` and `outlines`
  // after the letters that every face is asked for (`translit.ts`).
  points: number[];
  // The names that a font of icons shows as one drawing each. They are the last ones of `points`, in the same order.
  words: string[];
  // Whether they are so whatever the style says of ligatures.
  wordsAlways: boolean;
  // How many letters the TTF does not have that came from the fallback (Roboto), and how many came from nowhere.
  fallbackGlyphCount: number;
  missingGlyphCount: number;
}
