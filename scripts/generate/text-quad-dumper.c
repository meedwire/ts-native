// Text-quad dumper (build-time proof harness, Phase C2 of the self-hosted runtime).
//
// Links the REAL device text stack (packages/ts-native-compiler/src/runtime/macos/text/
// {text_layout.c,font_manager.c,utf8.c} — read-only) and dumps, with EXACT float
// bit patterns (IEEE-754 binary32 as %08x), everything the TS reimplementation in
// packages/ts-native-ui-engine/src/text/text-quads.ts must reproduce bit-identically:
//
//   atlas <font.ttf|default> [bitmap_out]
//     Bakes the font through ntui_font_manager_load_path (the SAME stbtt pack the
//     device performs at runtime; "default" = the frozen fallback atlas built by
//     ntui_font_manager_init from generated/default_font_atlas.h) and dumps the
//     atlas metadata + every glyph entry. Optionally writes the raw A8 bitmap.
//
//   frozen
//     Dumps the frozen generated header (NTUI_DEFAULT_FONT_GLYPHS) directly, for
//     the cross-check gate against a fresh bake.
//
//   quads <font.ttf|default> <font_size> <line_height> <origin_x> <baseline_y>
//         <box_width> <wrap01> <align> <direction> <letter_spacing> <word_spacing>
//         <text_indent> <text>
//     Mirrors examples/ts-native-ui-example/macos/src/ntui_macos_renderer.m
//     ntui_macos_metal_draw_glyph_atlas_text: builds the layout with
//     ntui_text_layout_build_with_policy and the vertex stream with
//     ntui_text_build_vertices_with_policy, then dumps line table + float bits.
//
// Compile (see scripts/generate/gen-font-metrics.ts / scripts/check-text-quads.ts):
//   cc -O2 -I<macos/text> text-quad-dumper.c <macos/text>/text_layout.c \
//      <macos/text>/font_manager.c <macos/text>/utf8.c -lm -o text-quad-dumper
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "font_manager.h"
#include "text_layout.h"
#include "generated/default_font_atlas.h"

static uint32_t float_bits(float value) {
  union {
    float f;
    uint32_t u;
  } pun;
  pun.f = value;
  return pun.u;
}

static float parse_float(const char *value) {
  return (float)strtod(value, NULL);
}

/* base/atlas do bake, sobrescritos por argv em `atlas` (faces de display). */
static float g_atlas_base_px = 48.0f;
static int g_atlas_dim = 1024;

static NtuiFontAtlas *load_atlas(NtuiFontManager *manager, const char *font_arg) {
  ntui_font_manager_init(manager);
  if (strcmp(font_arg, "default") == 0) return manager->default_font;
  NtuiFontAtlas *frozen_default = manager->default_font;
  NtuiFontAtlas *atlas = ntui_font_manager_load_path_sized(
      manager, "sans-serif", font_arg, 400, "normal", g_atlas_base_px, g_atlas_dim, g_atlas_dim);
  if (atlas == NULL || atlas == frozen_default) {
    fprintf(stderr, "font bake fell back to default (font not found?): %s\n", font_arg);
    return NULL;
  }
  return atlas;
}

static void dump_glyph(uint32_t codepoint, const NtuiFontGlyph *glyph) {
  printf(
      "GLYPH %u %08x %08x %08x %08x %08x %08x %08x %08x %08x\n",
      codepoint,
      float_bits(glyph->u0),
      float_bits(glyph->v0),
      float_bits(glyph->u1),
      float_bits(glyph->v1),
      float_bits(glyph->advance),
      float_bits(glyph->offset_x),
      float_bits(glyph->offset_y),
      float_bits(glyph->width),
      float_bits(glyph->height));
}

static int run_atlas(const char *font_arg, const char *bitmap_out) {
  NtuiFontManager manager;
  NtuiFontAtlas *atlas = load_atlas(&manager, font_arg);
  if (atlas == NULL) return 2;
  printf(
      "ATLAS family=%s base=%08x ascent=%08x descent=%08x width=%d height=%d glyphs=%d\n",
      atlas->family,
      float_bits(atlas->base_size_px),
      float_bits(atlas->ascent),
      float_bits(atlas->descent),
      atlas->width,
      atlas->height,
      atlas->glyph_count);
  for (int i = 0; i < atlas->glyph_count; i += 1) {
    dump_glyph(atlas->glyph_entries[i].codepoint, &atlas->glyph_entries[i].glyph);
  }
  if (bitmap_out != NULL && atlas->bitmap != NULL) {
    FILE *file = fopen(bitmap_out, "wb");
    if (file == NULL) {
      fprintf(stderr, "cannot open bitmap out: %s\n", bitmap_out);
      ntui_font_manager_destroy(&manager);
      return 2;
    }
    const size_t written = fwrite(atlas->bitmap, 1, atlas->bitmap_size, file);
    fclose(file);
    if (written != atlas->bitmap_size) {
      fprintf(stderr, "short bitmap write: %zu != %zu\n", written, atlas->bitmap_size);
      ntui_font_manager_destroy(&manager);
      return 2;
    }
    printf("BITMAP bytes=%zu path=%s\n", atlas->bitmap_size, bitmap_out);
  }
  ntui_font_manager_destroy(&manager);
  return 0;
}

static int run_frozen(void) {
  printf(
      "ATLAS family=frozen base=%08x ascent=%08x descent=%08x width=%d height=%d glyphs=%d\n",
      float_bits(NTUI_DEFAULT_FONT_BASE_SIZE_PX),
      float_bits(NTUI_DEFAULT_FONT_BASE_ASCENT),
      float_bits(NTUI_DEFAULT_FONT_BASE_DESCENT),
      NTUI_DEFAULT_FONT_ATLAS_WIDTH,
      NTUI_DEFAULT_FONT_ATLAS_HEIGHT,
      NTUI_DEFAULT_FONT_LAST_CHAR - NTUI_DEFAULT_FONT_FIRST_CHAR + 1);
  for (int codepoint = NTUI_DEFAULT_FONT_FIRST_CHAR; codepoint <= NTUI_DEFAULT_FONT_LAST_CHAR; codepoint += 1) {
    const NtuiGeneratedGlyph *source = &NTUI_DEFAULT_FONT_GLYPHS[codepoint - NTUI_DEFAULT_FONT_FIRST_CHAR];
    NtuiFontGlyph glyph = {
        .u0 = source->u0,
        .v0 = source->v0,
        .u1 = source->u1,
        .v1 = source->v1,
        .advance = source->advance,
        .offset_x = source->offsetX,
        .offset_y = source->offsetY,
        .width = source->width,
        .height = source->height,
    };
    dump_glyph((uint32_t)codepoint, &glyph);
  }
  return 0;
}

static int run_quads(int argc, char **argv) {
  if (argc < 15) {
    fprintf(stderr, "quads: missing arguments\n");
    return 2;
  }
  const char *font_arg = argv[2];
  const float font_size = parse_float(argv[3]);
  const float line_height = parse_float(argv[4]);
  const float origin_x = parse_float(argv[5]);
  const float baseline_y = parse_float(argv[6]);
  const float box_width = parse_float(argv[7]);
  const int wrap_enabled = atoi(argv[8]);
  const char *align_value = argv[9];
  const char *direction = argv[10];
  const float letter_spacing = parse_float(argv[11]);
  const float word_spacing = parse_float(argv[12]);
  const float text_indent = parse_float(argv[13]);
  const char *text = argv[14];

  NtuiFontManager manager;
  NtuiFontAtlas *font = load_atlas(&manager, font_arg);
  if (font == NULL) return 2;

  // Mirror ntui_macos_metal_draw_glyph_atlas_text (ntui_macos_renderer.m).
  NtuiTextLayoutPolicy policy = {
      .wrap_enabled = wrap_enabled,
      .has_explicit_line_height = line_height > 0.0f ? 1 : 0,
      .has_prelaid_text_run = 0,
      .letter_spacing_px = letter_spacing,
      .word_spacing_px = word_spacing,
      .text_indent_px = text_indent,
  };

  NtuiTextLayout layout;
  if (!ntui_text_layout_build_with_policy(
          text,
          font_size,
          line_height,
          box_width > 0.0f ? box_width : 0.0f,
          &policy,
          font,
          &layout)) {
    fprintf(stderr, "layout build failed\n");
    ntui_font_manager_destroy(&manager);
    return 2;
  }

  printf(
      "LAYOUT lines=%d width=%08x height=%08x\n",
      layout.line_count,
      float_bits(layout.width_px),
      float_bits(layout.height_px));
  for (int i = 0; i < layout.line_count; i += 1) {
    printf(
        "LINE %d %d %d %08x\n",
        i,
        layout.lines[i].start_index,
        layout.lines[i].count,
        float_bits(layout.lines[i].width_px));
  }

  float *vertices = NULL;
  int float_count = 0;
  const NtuiTextAlign align = ntui_text_align_from_string_with_direction(align_value, direction);
  const int ok = ntui_text_build_vertices_with_policy(
      text,
      &layout,
      font_size,
      line_height,
      origin_x,
      baseline_y,
      box_width > 0.0f ? box_width : 0.0f,
      align,
      font,
      &vertices,
      &float_count,
      &policy);
  if (!ok) {
    fprintf(stderr, "vertex build failed\n");
    ntui_text_layout_destroy(&layout);
    ntui_font_manager_destroy(&manager);
    return 2;
  }

  printf("FLOATS %d\n", float_count);
  for (int i = 0; i + 3 < float_count; i += 4) {
    printf(
        "V %08x %08x %08x %08x\n",
        float_bits(vertices[i]),
        float_bits(vertices[i + 1]),
        float_bits(vertices[i + 2]),
        float_bits(vertices[i + 3]));
  }

  if (vertices != NULL) free(vertices);
  ntui_text_layout_destroy(&layout);
  ntui_font_manager_destroy(&manager);
  return 0;
}

int main(int argc, char **argv) {
  if (argc < 2) {
    fprintf(stderr, "usage: %s atlas|frozen|quads ...\n", argv[0]);
    return 2;
  }
  if (strcmp(argv[1], "atlas") == 0) {
    if (argc < 3) {
      fprintf(stderr, "usage: %s atlas <font.ttf|default> [bitmap_out] [base_px] [atlas_dim]\n", argv[0]);
      return 2;
    }
    if (argc >= 5) g_atlas_base_px = (float)atof(argv[4]);
    if (argc >= 6) g_atlas_dim = atoi(argv[5]);
    return run_atlas(argv[2], argc >= 4 ? argv[3] : NULL);
  }
  if (strcmp(argv[1], "frozen") == 0) return run_frozen();
  if (strcmp(argv[1], "quads") == 0) return run_quads(argc, argv);
  fprintf(stderr, "unknown mode: %s\n", argv[1]);
  return 2;
}
