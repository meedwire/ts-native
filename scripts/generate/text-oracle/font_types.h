#pragma once

#include <stddef.h>
#include <stdint.h>

#define NTUI_FONT_ASCII_FIRST 32
#define NTUI_FONT_ASCII_LAST 126
#define NTUI_FONT_ASCII_COUNT (NTUI_FONT_ASCII_LAST - NTUI_FONT_ASCII_FIRST + 1)
#define NTUI_FONT_FAMILY_CAPACITY 64
#define NTUI_FONT_STYLE_CAPACITY 16

typedef struct NtuiFontGlyph {
  float u0;
  float v0;
  float u1;
  float v1;
  float advance;
  float offset_x;
  float offset_y;
  float width;
  float height;
} NtuiFontGlyph;

typedef struct NtuiFontGlyphEntry {
  uint32_t codepoint;
  NtuiFontGlyph glyph;
} NtuiFontGlyphEntry;

typedef struct NtuiFontAtlas {
  char family[NTUI_FONT_FAMILY_CAPACITY];
  char style[NTUI_FONT_STYLE_CAPACITY];
  int weight;
  float base_size_px;
  float ascent;
  float descent;
  float line_gap;
  int width;
  int height;
  unsigned char *bitmap;
  size_t bitmap_size;
  int owns_bitmap;
  unsigned int texture_id;
  NtuiFontGlyph ascii_glyphs[NTUI_FONT_ASCII_COUNT];
  NtuiFontGlyphEntry *glyph_entries;
  int glyph_count;
  int glyph_capacity;
} NtuiFontAtlas;
