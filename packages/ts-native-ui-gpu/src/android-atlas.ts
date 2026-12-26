// Where the bitmaps of the faces that come with the engine live on Android: symbols of the object linked into the app (font_atlas_a8.S).
// The name has to be a literal.
import { foreign } from "native:ffi";
import { FONT_FACE_SANS_SERIF_700 } from "@meedwire/ts-native-ui-engine/text/faces";

export function androidFaceAtlasPointer(faceId: number): number {
  return faceId === FONT_FACE_SANS_SERIF_700 ? foreign.symbolAddress("ntui_font_atlas_sans_serif_700") : foreign.symbolAddress("ntui_font_atlas_a8");
}
