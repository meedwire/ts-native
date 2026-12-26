// Canonical font-metrics dumper (build-time, cross-platform source of truth).
//
// Loads a bundled .ttf through the SHARED host bake (font_manager.c -> stb_truetype
// PackFontRanges), then dumps per-codepoint advances normalized to EM
// (advance / base_size_px) plus ascent/descent/lineGap in EM (hhea, escala de em do CSS). Because every native host
// (android/ios/macos/windows/linux) bakes from the SAME .ttf with the SAME stbtt
// path, advance/base_size is identical everywhere — so this EM table is the single
// authoritative metric consumed by BOTH the JS layout engine and every host.
//
// Consumers compute width_px = emAdvance[cp] * fontSize, which equals the host's
// `glyph.advance * (fontSize / base_size)` exactly. Run via scripts/generate/gen-font-metrics.ts.
//
//   cc -O2 -I<macos/text> font-metrics-dumper.c <macos/text>/font_manager.c <macos/text>/utf8.c -lm -o dumper
//   ./dumper <font.ttf>
#include <stdio.h>
#include "font_manager.h"

static void dump_codepoint(const NtuiFontAtlas *f, unsigned cp) {
  const NtuiFontGlyph *g = ntui_font_manager_find_glyph(f, cp);
  if (g == NULL) return;
  printf("ADV %u %.8f\n", cp, g->advance / f->base_size_px);
}

int main(int argc, char **argv) {
  if (argc < 2) { fprintf(stderr, "usage: %s <font.ttf>\n", argv[0]); return 2; }
  const char *font_path = argv[1];
  NtuiFontManager mgr;
  ntui_font_manager_init(&mgr);
  NtuiFontAtlas *f = ntui_font_manager_load_path(&mgr, "bundled", font_path, 400, "normal");
  if (f == NULL) { fprintf(stderr, "load failed: %s\n", font_path); return 2; }

  printf("META base=%.4f ascentEm=%.8f descentEm=%.8f lineGapEm=%.8f\n",
         f->base_size_px, f->ascent / f->base_size_px, f->descent / f->base_size_px, f->line_gap / f->base_size_px);
  // ASCII 32..126
  for (unsigned cp = 32; cp <= 126; cp++) dump_codepoint(f, cp);
  // Latin-1 supplement 0xA0..0xFF (accents — pt-BR etc.)
  for (unsigned cp = 0x00A0; cp <= 0x00FF; cp++) dump_codepoint(f, cp);

  ntui_font_manager_destroy(&mgr);
  return 0;
}
