#include "font_manager.h"

#include "generated/default_font_atlas.h"

#define STB_TRUETYPE_IMPLEMENTATION
#include "stb_truetype.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static const int kNtuiExtraCodepoints[] = {
    0x03C0, 0x0394, 0x00F7, 0x00D7, 0x221A,
    0x2022, 0x2713, 0x2122, 0x20AC, 0x00B0, 0x2212,
    0x2013, 0x2014, 0x2018, 0x2019, 0x201A, 0x201C, 0x201D, 0x201E, 0x2020, 0x2021, 0x2026, 0x2030, 0x2039, 0x203A,
    0x2044, 0x2190, 0x2191, 0x2192, 0x2193, 0x2194, 0x2248, 0x2260, 0x2264, 0x2265, 0x25A0, 0x25B2, 0x25BC,
    0x2318, 0x2325, 0x21E7, 0x2303, 0x23CE, 0x232B, 0x2715, 0x22EE, 0x22EF, 0x2605, 0x2606, 0x25CF, 0x25CB, 0x25B6, 0x25C0, 0x2630, 0x2665, 0x221E,
};

static void ntui_copy_family(char *target, const char *source) {
  if (source == NULL || *source == 0) {
    target[0] = 0;
    return;
  }
  strncpy(target, source, NTUI_FONT_FAMILY_CAPACITY - 1);
  target[NTUI_FONT_FAMILY_CAPACITY - 1] = 0;
}

static void ntui_copy_style(char *target, const char *source) {
  if (source == NULL || *source == 0) {
    strncpy(target, "normal", NTUI_FONT_STYLE_CAPACITY - 1);
    target[NTUI_FONT_STYLE_CAPACITY - 1] = 0;
    return;
  }
  strncpy(target, source, NTUI_FONT_STYLE_CAPACITY - 1);
  target[NTUI_FONT_STYLE_CAPACITY - 1] = 0;
}

static const char *ntui_normalize_style(const char *style) {
  if (style == NULL || *style == 0) return "normal";
  return style;
}

static int ntui_ascii_lower(int code) {
  if (code >= 'A' && code <= 'Z') return code + ('a' - 'A');
  return code;
}

static int ntui_family_equals(const char *left, const char *right) {
  if (left == NULL || right == NULL) return 0;
  while (*left != 0 && *right != 0) {
    if (ntui_ascii_lower((unsigned char)*left) != ntui_ascii_lower((unsigned char)*right)) return 0;
    left += 1;
    right += 1;
  }
  return *left == 0 && *right == 0;
}

static int ntui_normalize_weight(int weight) {
  return weight <= 0 ? 400 : weight;
}

static NtuiFontAtlas *ntui_font_atlas_alloc(const char *family, int weight, const char *style) {
  NtuiFontAtlas *atlas = (NtuiFontAtlas *)calloc(1, sizeof(NtuiFontAtlas));
  if (atlas == NULL) return NULL;
  ntui_copy_family(atlas->family, family);
  ntui_copy_style(atlas->style, ntui_normalize_style(style));
  atlas->weight = ntui_normalize_weight(weight);
  return atlas;
}

static void ntui_font_atlas_free(NtuiFontAtlas *atlas) {
  if (atlas == NULL) return;
  if (atlas->glyph_entries != NULL) free(atlas->glyph_entries);
  if (atlas->owns_bitmap && atlas->bitmap != NULL) free(atlas->bitmap);
  free(atlas);
}

static int ntui_font_atlas_add_glyph(NtuiFontAtlas *atlas, uint32_t codepoint, const NtuiFontGlyph *glyph) {
  if (atlas->glyph_count == atlas->glyph_capacity) {
    int next_capacity = atlas->glyph_capacity == 0 ? 128 : atlas->glyph_capacity * 2;
    NtuiFontGlyphEntry *next_entries =
        (NtuiFontGlyphEntry *)realloc(atlas->glyph_entries, (size_t)next_capacity * sizeof(NtuiFontGlyphEntry));
    if (next_entries == NULL) return 0;
    atlas->glyph_entries = next_entries;
    atlas->glyph_capacity = next_capacity;
  }
  atlas->glyph_entries[atlas->glyph_count].codepoint = codepoint;
  atlas->glyph_entries[atlas->glyph_count].glyph = *glyph;
  atlas->glyph_count += 1;
  if (codepoint >= NTUI_FONT_ASCII_FIRST && codepoint <= NTUI_FONT_ASCII_LAST) {
    atlas->ascii_glyphs[codepoint - NTUI_FONT_ASCII_FIRST] = *glyph;
  }
  return 1;
}

static NtuiFontAtlas *ntui_font_manager_build_default(void) {
  NtuiFontAtlas *atlas = ntui_font_atlas_alloc("default", 400, "normal");
  if (atlas == NULL) return NULL;
  atlas->base_size_px = NTUI_DEFAULT_FONT_BASE_SIZE_PX;
  atlas->ascent = NTUI_DEFAULT_FONT_BASE_ASCENT;
  atlas->descent = NTUI_DEFAULT_FONT_BASE_DESCENT;
  atlas->width = NTUI_DEFAULT_FONT_ATLAS_WIDTH;
  atlas->height = NTUI_DEFAULT_FONT_ATLAS_HEIGHT;
  atlas->bitmap = (unsigned char *)NTUI_DEFAULT_FONT_BITMAP;
  atlas->bitmap_size = (size_t)NTUI_DEFAULT_FONT_ATLAS_WIDTH * (size_t)NTUI_DEFAULT_FONT_ATLAS_HEIGHT;
  atlas->owns_bitmap = 0;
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
    if (!ntui_font_atlas_add_glyph(atlas, (uint32_t)codepoint, &glyph)) {
      ntui_font_atlas_free(atlas);
      return NULL;
    }
  }
  return atlas;
}

static NtuiFontAtlas *ntui_font_manager_find_exact(
    NtuiFontManager *manager,
    const char *family,
    int weight,
    const char *style) {
  if (manager == NULL) return NULL;
  if (family == NULL || *family == 0) return NULL;
  const int normalized_weight = ntui_normalize_weight(weight);
  const char *normalized_style = ntui_normalize_style(style);
  for (int i = 0; i < manager->font_count; i += 1) {
    NtuiFontAtlas *current = manager->fonts[i];
    if (
        current != NULL &&
        ntui_family_equals(current->family, family) &&
        current->weight == normalized_weight &&
        strcmp(current->style, normalized_style) == 0) {
      return current;
    }
  }
  return NULL;
}

static int ntui_font_manager_register(NtuiFontManager *manager, NtuiFontAtlas *atlas) {
  if (manager == NULL || atlas == NULL) return 0;
  if (manager->font_count >= NTUI_FONT_MANAGER_CAPACITY) return 0;
  manager->fonts[manager->font_count] = atlas;
  manager->font_count += 1;
  if (manager->default_font == NULL || strcmp(manager->default_font->family, "default") == 0) {
    manager->default_font = atlas;
  }
  return 1;
}

void ntui_font_manager_init(NtuiFontManager *manager) {
  if (manager == NULL) return;
  memset(manager, 0, sizeof(*manager));
  NtuiFontAtlas *fallback = ntui_font_manager_build_default();
  if (fallback != NULL) {
    manager->fonts[0] = fallback;
    manager->font_count = 1;
    manager->default_font = fallback;
  }
}

void ntui_font_manager_destroy(NtuiFontManager *manager) {
  if (manager == NULL) return;
  for (int i = 0; i < manager->font_count; i += 1) {
    ntui_font_atlas_free(manager->fonts[i]);
    manager->fonts[i] = NULL;
  }
  manager->font_count = 0;
  manager->default_font = NULL;
}

void ntui_font_manager_reset_textures(NtuiFontManager *manager) {
  if (manager == NULL) return;
  for (int i = 0; i < manager->font_count; i += 1) {
    if (manager->fonts[i] != NULL) manager->fonts[i]->texture_id = 0;
  }
}

static void ntui_copy_font_path(char *target, size_t target_size, const char *source) {
  if (target_size == 0) return;
  target[0] = 0;
  if (source == NULL || *source == 0) return;

  const char *path = source;
  static const char *localhost_prefix = "file://localhost";
  static const char *file_prefix = "file://";
  if (strncmp(path, localhost_prefix, strlen(localhost_prefix)) == 0) {
    path += strlen(localhost_prefix);
  } else if (strncmp(path, file_prefix, strlen(file_prefix)) == 0) {
    path += strlen(file_prefix);
  }
  strncpy(target, path, target_size - 1);
  target[target_size - 1] = 0;
}

static unsigned char *ntui_read_file(const char *font_path, size_t *out_length) {
  if (out_length != NULL) *out_length = 0;
  if (font_path == NULL || *font_path == 0) return NULL;

  char path[4096];
  ntui_copy_font_path(path, sizeof(path), font_path);
  if (path[0] == 0) return NULL;

  FILE *file = fopen(path, "rb");
  if (file == NULL) return NULL;
  if (fseek(file, 0, SEEK_END) != 0) {
    fclose(file);
    return NULL;
  }
  long length = ftell(file);
  if (length <= 0) {
    fclose(file);
    return NULL;
  }
  if (fseek(file, 0, SEEK_SET) != 0) {
    fclose(file);
    return NULL;
  }
  unsigned char *buffer = (unsigned char *)malloc((size_t)length);
  if (buffer == NULL) {
    fclose(file);
    return NULL;
  }
  size_t read_count = fread(buffer, 1, (size_t)length, file);
  fclose(file);
  if (read_count != (size_t)length) {
    free(buffer);
    return NULL;
  }
  if (out_length != NULL) *out_length = (size_t)length;
  return buffer;
}

static NtuiFontAtlas *ntui_font_manager_bake_font(
    const char *family,
    int weight,
    const char *style,
    const unsigned char *ttf_data,
    size_t ttf_length,
    float target_px,
    int atlas_width,
    int atlas_height) {
  if (ttf_data == NULL || ttf_length == 0) return NULL;
  int font_offset = stbtt_GetFontOffsetForIndex(ttf_data, 0);
  if (font_offset < 0) return NULL;

  stbtt_fontinfo info;
  if (!stbtt_InitFont(&info, ttf_data, font_offset)) return NULL;

  unsigned char *bitmap = (unsigned char *)calloc((size_t)atlas_width * (size_t)atlas_height, 1);
  if (bitmap == NULL) return NULL;

  stbtt_pack_context pack_context;
  if (!stbtt_PackBegin(&pack_context, bitmap, atlas_width, atlas_height, 0, 1, NULL)) {
    free(bitmap);
    return NULL;
  }

  stbtt_packedchar basic_chars[95];
  stbtt_packedchar latin1_chars[96];
  stbtt_packedchar extra_chars[sizeof(kNtuiExtraCodepoints) / sizeof(kNtuiExtraCodepoints[0])];
  stbtt_pack_range ranges[3];
  memset(ranges, 0, sizeof(ranges));

  ranges[0].font_size = STBTT_POINT_SIZE(target_px);
  ranges[0].first_unicode_codepoint_in_range = 32;
  ranges[0].num_chars = 95;
  ranges[0].chardata_for_range = basic_chars;

  ranges[1].font_size = STBTT_POINT_SIZE(target_px);
  ranges[1].first_unicode_codepoint_in_range = 0x00A0;
  ranges[1].num_chars = 96;
  ranges[1].chardata_for_range = latin1_chars;

  ranges[2].font_size = STBTT_POINT_SIZE(target_px);
  ranges[2].first_unicode_codepoint_in_range = 0;
  ranges[2].array_of_unicode_codepoints = (int *)kNtuiExtraCodepoints;
  ranges[2].num_chars = (int)(sizeof(kNtuiExtraCodepoints) / sizeof(kNtuiExtraCodepoints[0]));
  ranges[2].chardata_for_range = extra_chars;

  if (!stbtt_PackFontRanges(&pack_context, ttf_data, font_offset, ranges, 3)) {
    stbtt_PackEnd(&pack_context);
    free(bitmap);
    return NULL;
  }
  stbtt_PackEnd(&pack_context);

  int ascent = 0;
  int descent = 0;
  int line_gap = 0;
  stbtt_GetFontVMetrics(&info, &ascent, &descent, &line_gap);
  /* ESCALA DE EM (CSS): `font-size` e o em da fonte, entao o atlas e as metricas
   * saem em pixels de em (unitsPerEm -> target_px). Antes o bake usava
   * ScaleForPixelHeight (altura hhea = ascent-descent), o que encolhia todo glifo
   * por (ascent-descent)/em (1,32 a 1,60 conforme a face) frente ao CSS. */
  float scale = stbtt_ScaleForMappingEmToPixels(&info, target_px);

  NtuiFontAtlas *atlas = ntui_font_atlas_alloc(family, weight, style);
  if (atlas == NULL) {
    free(bitmap);
    return NULL;
  }
  atlas->base_size_px = target_px;
  atlas->ascent = (float)ascent * scale;
  atlas->descent = (float)(-descent) * scale;
  atlas->line_gap = (float)line_gap * scale;
  atlas->width = atlas_width;
  atlas->height = atlas_height;
  atlas->bitmap = bitmap;
  atlas->bitmap_size = (size_t)atlas_width * (size_t)atlas_height;
  atlas->owns_bitmap = 1;

  for (int i = 0; i < 95; i += 1) {
    const stbtt_packedchar *source = &basic_chars[i];
    NtuiFontGlyph glyph = {
        .u0 = source->x0 / (float)atlas_width,
        .v0 = source->y0 / (float)atlas_height,
        .u1 = source->x1 / (float)atlas_width,
        .v1 = source->y1 / (float)atlas_height,
        .advance = source->xadvance,
        .offset_x = source->xoff,
        .offset_y = source->yoff,
        .width = (float)(source->x1 - source->x0),
        .height = (float)(source->y1 - source->y0),
    };
    if (!ntui_font_atlas_add_glyph(atlas, (uint32_t)(32 + i), &glyph)) {
      ntui_font_atlas_free(atlas);
      return NULL;
    }
  }

  for (int i = 0; i < 96; i += 1) {
    const stbtt_packedchar *source = &latin1_chars[i];
    NtuiFontGlyph glyph = {
        .u0 = source->x0 / (float)atlas_width,
        .v0 = source->y0 / (float)atlas_height,
        .u1 = source->x1 / (float)atlas_width,
        .v1 = source->y1 / (float)atlas_height,
        .advance = source->xadvance,
        .offset_x = source->xoff,
        .offset_y = source->yoff,
        .width = (float)(source->x1 - source->x0),
        .height = (float)(source->y1 - source->y0),
    };
    if (!ntui_font_atlas_add_glyph(atlas, (uint32_t)(0x00A0 + i), &glyph)) {
      ntui_font_atlas_free(atlas);
      return NULL;
    }
  }

  for (int i = 0; i < (int)(sizeof(kNtuiExtraCodepoints) / sizeof(kNtuiExtraCodepoints[0])); i += 1) {
    const stbtt_packedchar *source = &extra_chars[i];
    NtuiFontGlyph glyph = {
        .u0 = source->x0 / (float)atlas_width,
        .v0 = source->y0 / (float)atlas_height,
        .u1 = source->x1 / (float)atlas_width,
        .v1 = source->y1 / (float)atlas_height,
        .advance = source->xadvance,
        .offset_x = source->xoff,
        .offset_y = source->yoff,
        .width = (float)(source->x1 - source->x0),
        .height = (float)(source->y1 - source->y0),
    };
    if (!ntui_font_atlas_add_glyph(atlas, (uint32_t)kNtuiExtraCodepoints[i], &glyph)) {
      ntui_font_atlas_free(atlas);
      return NULL;
    }
  }

  return atlas;
}

static NtuiFontAtlas *ntui_font_manager_load_path_internal(
    NtuiFontManager *manager,
    const char *family,
    const char *font_path,
    int weight,
    const char *style,
    int *out_registered);

static NtuiFontAtlas *ntui_font_manager_load_path_internal_sized(
    NtuiFontManager *manager,
    const char *family,
    const char *font_path,
    int weight,
    const char *style,
    float base_px,
    int atlas_w,
    int atlas_h,
    int *out_registered) {
  if (out_registered != NULL) *out_registered = 0;
  if (manager == NULL) return NULL;

  NtuiFontAtlas *existing = ntui_font_manager_find_exact(manager, family, weight, style);
  if (existing != NULL) {
    if (out_registered != NULL) *out_registered = 1;
    return existing;
  }

  size_t ttf_length = 0;
  unsigned char *ttf_data = ntui_read_file(font_path, &ttf_length);
  if (ttf_data == NULL) return manager->default_font;
  NtuiFontAtlas *atlas = ntui_font_manager_bake_font(
      family,
      weight,
      style,
      ttf_data,
      ttf_length,
      base_px,
      atlas_w,
      atlas_h);
  if (atlas == NULL) {
    atlas = ntui_font_manager_bake_font(
        family,
        weight,
        style,
        ttf_data,
        ttf_length,
        64.0f,
        2048,
        2048);
  }
  free(ttf_data);
  if (atlas == NULL) return manager->default_font;
  if (!ntui_font_manager_register(manager, atlas)) {
    ntui_font_atlas_free(atlas);
    return manager->default_font;
  }
  if (out_registered != NULL) *out_registered = 1;
  return atlas;
}
static NtuiFontAtlas *ntui_font_manager_load_path_internal(
    NtuiFontManager *manager,
    const char *family,
    const char *font_path,
    int weight,
    const char *style,
    int *out_registered) {
  return ntui_font_manager_load_path_internal_sized(
      manager, family, font_path, weight, style, 48.0f, 1024, 1024, out_registered);
}


int ntui_font_manager_register_path(
    NtuiFontManager *manager,
    const char *family,
    const char *font_path,
    int weight,
    const char *style) {
  int registered = 0;
  (void)ntui_font_manager_load_path_internal(manager, family, font_path, weight, style, &registered);
  return registered;
}

/* Bake com base/dimensoes explicitas — usado pelo baker de build (gen-font-metrics)
 * para faces de display que renderizam ACIMA de 48px fisicos no device (upscale
 * linear borra; assar na maior escala de uso deixa o caminho downscale-only). */
NtuiFontAtlas *ntui_font_manager_load_path_sized(
    NtuiFontManager *manager,
    const char *family,
    const char *font_path,
    int weight,
    const char *style,
    float base_px,
    int atlas_w,
    int atlas_h) {
  return ntui_font_manager_load_path_internal_sized(
      manager, family, font_path, weight, style, base_px, atlas_w, atlas_h, NULL);
}

NtuiFontAtlas *ntui_font_manager_load_path(
    NtuiFontManager *manager,
    const char *family,
    const char *font_path,
    int weight,
    const char *style) {
  return ntui_font_manager_load_path_internal(manager, family, font_path, weight, style, NULL);
}

NtuiFontAtlas *ntui_font_manager_get_font(
    NtuiFontManager *manager,
    const char *family,
    int weight,
    const char *style) {
  if (manager == NULL) return NULL;
  if (family == NULL || *family == 0) return manager->default_font;
  NtuiFontAtlas *exact = ntui_font_manager_find_exact(manager, family, weight, style);
  if (exact != NULL) return exact;
  NtuiFontAtlas *fallback = ntui_font_manager_find_exact(manager, family, 400, "normal");
  if (fallback != NULL) return fallback;
  NtuiFontAtlas *roboto = ntui_font_manager_find_exact(manager, "Roboto", weight, style);
  if (roboto == NULL) roboto = ntui_font_manager_find_exact(manager, "Roboto", 400, "normal");
  if (roboto != NULL) return roboto;
  return manager->default_font;
}

const NtuiFontGlyph *ntui_font_manager_find_glyph(const NtuiFontAtlas *font, uint32_t codepoint) {
  if (font == NULL) return NULL;
  if (codepoint >= NTUI_FONT_ASCII_FIRST && codepoint <= NTUI_FONT_ASCII_LAST) {
    return &font->ascii_glyphs[codepoint - NTUI_FONT_ASCII_FIRST];
  }
  for (int i = 0; i < font->glyph_count; i += 1) {
    if (font->glyph_entries[i].codepoint == codepoint) return &font->glyph_entries[i].glyph;
  }
  if ('?' >= NTUI_FONT_ASCII_FIRST && '?' <= NTUI_FONT_ASCII_LAST) {
    return &font->ascii_glyphs['?' - NTUI_FONT_ASCII_FIRST];
  }
  return &font->ascii_glyphs[0];
}
