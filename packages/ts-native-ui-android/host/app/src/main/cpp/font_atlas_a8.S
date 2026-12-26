// The bitmaps of the fonts that come with the engine, inside the library. `scripts/generate/gen-font-metrics.ts` makes them together with the tables of
// the glyphs (`ts-native-ui-engine/src/text/generated`); `ts-native-ui-gpu/src/android-atlas.ts` finds them here by name.

  .section .rodata
  .p2align 4
  .global ntui_font_atlas_a8
  .hidden ntui_font_atlas_a8
ntui_font_atlas_a8:
  .incbin "font-atlas-sans-serif.a8.bin"

  .p2align 4
  .global ntui_font_atlas_sans_serif_700
  .hidden ntui_font_atlas_sans_serif_700
ntui_font_atlas_sans_serif_700:
  .incbin "font-atlas-sans-serif-700.a8.bin"
