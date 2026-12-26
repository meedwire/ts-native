// A font of the app, read when it is compiled. Only the type: `ts-native-ui-app/src/font-bake` makes it and `app-fonts.ts` registers it.
// See TS_NATIVE_UI_TEXT_FLOW.md.
import type { BundledFaceMetrics } from "./faces";

export interface AppFontBake {
  // The same as those of the faces that come with the engine; `family` is only a label.
  metrics: BundledFaceMetrics;
  // How many letters the TTF does not have that came from the fallback (Roboto), and how many came from nowhere.
  fallbackGlyphCount: number;
  missingGlyphCount: number;
}
