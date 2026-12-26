#include "text_layout.h"

#include "utf8.h"

#include <ctype.h>
#include <stdlib.h>
#include <string.h>

NtuiTextAlign ntui_text_align_from_string(const char *value) {
  if (value == NULL || *value == 0) return NTUI_TEXT_ALIGN_START;
  if (strcmp(value, "left") == 0) return NTUI_TEXT_ALIGN_LEFT;
  if (strcmp(value, "center") == 0) return NTUI_TEXT_ALIGN_CENTER;
  if (strcmp(value, "right") == 0) return NTUI_TEXT_ALIGN_RIGHT;
  if (strcmp(value, "end") == 0) return NTUI_TEXT_ALIGN_END;
  return NTUI_TEXT_ALIGN_START;
}

NtuiTextAlign ntui_text_align_from_string_with_direction(const char *value, const char *direction) {
  const NtuiTextAlign align = ntui_text_align_from_string(value);
  const int rtl = direction != NULL && strcmp(direction, "rtl") == 0;
  if (align == NTUI_TEXT_ALIGN_START) return rtl ? NTUI_TEXT_ALIGN_RIGHT : NTUI_TEXT_ALIGN_LEFT;
  if (align == NTUI_TEXT_ALIGN_END) return rtl ? NTUI_TEXT_ALIGN_LEFT : NTUI_TEXT_ALIGN_RIGHT;
  return align;
}

float ntui_text_default_line_height(const NtuiFontAtlas *font, float font_size_px) {
  if (font == NULL || font->base_size_px <= 0.0f) return font_size_px;
  return ((font->ascent + font->descent) * font_size_px) / font->base_size_px;
}

static int ntui_text_is_break_space(uint32_t codepoint) {
  return codepoint == ' ' || codepoint == '\t' || codepoint == 0x00A0;
}

static float ntui_text_glyph_advance(
    const NtuiFontAtlas *font,
    uint32_t codepoint,
    float scale,
    float letter_spacing_px,
    float word_spacing_px) {
  uint32_t render_codepoint = codepoint == '\t' ? ' ' : codepoint;
  const NtuiFontGlyph *glyph = ntui_font_manager_find_glyph(font, render_codepoint);
  if (glyph == NULL) return 0.0f;
  float advance = glyph->advance * scale;
  advance += letter_spacing_px;
  if (ntui_text_is_break_space(render_codepoint)) advance += word_spacing_px;
  return advance;
}

static float ntui_text_resolve_line_height(
    const NtuiFontAtlas *font,
    float font_size_px,
    float line_height_px,
    int has_explicit_line_height) {
  if (has_explicit_line_height && line_height_px > 0.0f) return line_height_px;
  return ntui_text_default_line_height(font, font_size_px);
}

int ntui_text_layout_build_with_policy(
    const char *text,
    float font_size_px,
    float line_height_px,
    float max_width_px,
    const NtuiTextLayoutPolicy *policy,
    const NtuiFontAtlas *font,
    NtuiTextLayout *out_layout) {
  memset(out_layout, 0, sizeof(*out_layout));
  if (text == NULL || *text == 0 || font == NULL || font_size_px <= 0.0f) return 1;
  const int wrap_enabled = policy == NULL ? (max_width_px > 0.0f) : (policy->wrap_enabled && !policy->has_prelaid_text_run);
  const int use_default_line_height = policy == NULL ? (line_height_px <= 0.0f) : !policy->has_explicit_line_height;
  const float letter_spacing_px = policy == NULL ? 0.0f : policy->letter_spacing_px;
  const float word_spacing_px = policy == NULL ? 0.0f : policy->word_spacing_px;
  const float text_indent_px = policy == NULL ? 0.0f : policy->text_indent_px;
  const float resolved_line_height = ntui_text_resolve_line_height(
      font,
      font_size_px,
      line_height_px,
      !use_default_line_height);

  NtuiDecodedCodepoint *decoded = NULL;
  int decoded_count = 0;
  if (!ntui_utf8_decode(text, &decoded, &decoded_count)) return 0;
  if (decoded_count == 0) return 1;

  NtuiTextLine *lines = (NtuiTextLine *)calloc((size_t)decoded_count + 1, sizeof(NtuiTextLine));
  if (lines == NULL) {
    ntui_utf8_free(decoded);
    return 0;
  }

  float scale = font_size_px / font->base_size_px;
  float max_width = max_width_px > 0.0f ? max_width_px : 0.0f;
  int line_count = 0;
  int line_start = 0;
  float line_width = text_indent_px > 0.0f ? text_indent_px : 0.0f;
  int last_break = -1;
  float width_at_break = 0.0f;

  for (int index = 0; index < decoded_count; index += 1) {
    uint32_t codepoint = decoded[index].codepoint;
    if (codepoint == '\r') continue;
    if (codepoint == '\n') {
      lines[line_count].start_index = line_start;
      lines[line_count].count = index - line_start;
      lines[line_count].width_px = line_width;
      line_count += 1;
      line_start = index + 1;
      line_width = 0.0f;
      last_break = -1;
      width_at_break = 0.0f;
      continue;
    }

    float advance = ntui_text_glyph_advance(font, codepoint, scale, letter_spacing_px, word_spacing_px);
    int exceeds = wrap_enabled && max_width > 0.0f && line_width + advance > max_width + 0.5f;

    if (exceeds && line_start == index) {
      lines[line_count].start_index = line_start;
      lines[line_count].count = 1;
      lines[line_count].width_px = line_width + advance;
      line_count += 1;
      line_start = index + 1;
      line_width = 0.0f;
      last_break = -1;
      width_at_break = 0.0f;
      continue;
    }

    if (exceeds) {
      int break_position = (last_break >= line_start) ? last_break : index;
      float break_width = (last_break >= line_start) ? width_at_break : line_width;
      lines[line_count].start_index = line_start;
      lines[line_count].count = break_position - line_start;
      lines[line_count].width_px = break_width;
      line_count += 1;
      if (last_break >= line_start) {
        index = break_position - 1;
      } else {
        index = break_position - 1;
      }
      line_start = break_position;
      line_width = 0.0f;
      last_break = -1;
      width_at_break = 0.0f;
      continue;
    }

    line_width += advance;
    if (ntui_text_is_break_space(codepoint)) {
      last_break = index + 1;
      width_at_break = line_width;
    }
  }

  lines[line_count].start_index = line_start;
  lines[line_count].count = decoded_count - line_start;
  lines[line_count].width_px = line_width;
  line_count += 1;

  float max_line_width = 0.0f;
  for (int i = 0; i < line_count; i += 1) {
    if (lines[i].width_px > max_line_width) max_line_width = lines[i].width_px;
  }
  out_layout->lines = lines;
  out_layout->line_count = line_count;
  out_layout->width_px = max_line_width;
  out_layout->height_px = resolved_line_height * line_count;
  ntui_utf8_free(decoded);
  return 1;
}

int ntui_text_layout_build(
    const char *text,
    float font_size_px,
    float line_height_px,
    float max_width_px,
    int wrap_enabled,
    const NtuiFontAtlas *font,
    NtuiTextLayout *out_layout) {
  NtuiTextLayoutPolicy policy = {
      .wrap_enabled = wrap_enabled,
      .has_explicit_line_height = line_height_px > 0.0f,
      .has_prelaid_text_run = 0,
      .letter_spacing_px = 0.0f,
      .word_spacing_px = 0.0f,
      .text_indent_px = 0.0f,
  };
  return ntui_text_layout_build_with_policy(
      text,
      font_size_px,
      line_height_px,
      max_width_px,
      &policy,
      font,
      out_layout);
}

void ntui_text_layout_destroy(NtuiTextLayout *layout) {
  if (layout->lines != NULL) free(layout->lines);
  layout->lines = NULL;
  layout->line_count = 0;
  layout->width_px = 0.0f;
  layout->height_px = 0.0f;
}

static int ntui_text_line_ink_bounds(
    const NtuiTextLine *line,
    const NtuiDecodedCodepoint *decoded,
    int decoded_count,
    const NtuiFontAtlas *font,
    float scale,
    float letter_spacing_px,
    float word_spacing_px,
    float text_indent_px,
    float *out_min_x,
    float *out_max_x) {
  float pen_x = line->start_index == 0 && text_indent_px > 0.0f ? text_indent_px : 0.0f;
  float min_x = 0.0f;
  float max_x = 0.0f;
  int has_bounds = 0;

  for (int j = 0; j < line->count; j += 1) {
    int decoded_index = line->start_index + j;
    if (decoded_index < 0 || decoded_index >= decoded_count) continue;
    uint32_t codepoint = decoded[decoded_index].codepoint;
    if (codepoint == '\r' || codepoint == '\n') continue;

    const NtuiFontGlyph *glyph = ntui_font_manager_find_glyph(font, codepoint == '\t' ? ' ' : codepoint);
    if (glyph == NULL) continue;

    if (glyph->width > 0.0f && glyph->height > 0.0f) {
      float glyph_min_x = pen_x + glyph->offset_x * scale;
      float glyph_max_x = glyph_min_x + glyph->width * scale;
      if (!has_bounds) {
        min_x = glyph_min_x;
        max_x = glyph_max_x;
        has_bounds = 1;
      } else {
        if (glyph_min_x < min_x) min_x = glyph_min_x;
        if (glyph_max_x > max_x) max_x = glyph_max_x;
      }
    }

    pen_x += ntui_text_glyph_advance(font, codepoint, scale, letter_spacing_px, word_spacing_px);
  }

  if (!has_bounds) return 0;
  *out_min_x = min_x;
  *out_max_x = max_x;
  return 1;
}

static float ntui_text_aligned_line_x(
    float origin_x,
    float content_width,
    NtuiTextAlign align,
    const NtuiTextLine *line,
    const NtuiDecodedCodepoint *decoded,
    int decoded_count,
    const NtuiFontAtlas *font,
    float scale,
    float letter_spacing_px,
    float word_spacing_px,
    float text_indent_px) {
  float delta = content_width - line->width_px;
  if (delta <= 0.0f) return origin_x;

  float ink_min_x = 0.0f;
  float ink_max_x = 0.0f;
  int has_ink_bounds = ntui_text_line_ink_bounds(
      line,
      decoded,
      decoded_count,
      font,
      scale,
      letter_spacing_px,
      word_spacing_px,
      text_indent_px,
      &ink_min_x,
      &ink_max_x);

  if (align == NTUI_TEXT_ALIGN_CENTER) {
    if (!has_ink_bounds) return origin_x + delta * 0.5f;
    return origin_x + content_width * 0.5f - (ink_min_x + ink_max_x) * 0.5f;
  }

  if (align == NTUI_TEXT_ALIGN_RIGHT || align == NTUI_TEXT_ALIGN_END) {
    if (!has_ink_bounds) return origin_x + delta;
    return origin_x + content_width - ink_max_x;
  }

  return origin_x;
}

int ntui_text_build_vertices_with_policy(
    const char *text,
    const NtuiTextLayout *layout,
    float font_size_px,
    float line_height_px,
    float origin_x,
    float baseline_y,
    float content_width,
    NtuiTextAlign align,
    const NtuiFontAtlas *font,
    float **out_vertices,
    int *out_float_count,
    const NtuiTextLayoutPolicy *policy) {
  *out_vertices = NULL;
  *out_float_count = 0;
  if (text == NULL || *text == 0 || layout == NULL || layout->line_count == 0 || font == NULL || font_size_px <= 0.0f) {
    return 1;
  }
  const int use_default_line_height = policy == NULL ? (line_height_px <= 0.0f) : !policy->has_explicit_line_height;
  const float line_advance = ntui_text_resolve_line_height(
      font,
      font_size_px,
      line_height_px,
      !use_default_line_height);
  const float letter_spacing_px = policy == NULL ? 0.0f : policy->letter_spacing_px;
  const float word_spacing_px = policy == NULL ? 0.0f : policy->word_spacing_px;
  const float text_indent_px = policy == NULL ? 0.0f : policy->text_indent_px;

  NtuiDecodedCodepoint *decoded = NULL;
  int decoded_count = 0;
  if (!ntui_utf8_decode(text, &decoded, &decoded_count)) return 0;

  float scale = font_size_px / font->base_size_px;
  float effective_line_advance = line_advance;
  int glyph_count = 0;
  for (int i = 0; i < layout->line_count; i += 1) {
    const NtuiTextLine *line = &layout->lines[i];
    for (int j = 0; j < line->count; j += 1) {
      int decoded_index = line->start_index + j;
      if (decoded_index < 0 || decoded_index >= decoded_count) continue;
      uint32_t codepoint = decoded[decoded_index].codepoint;
      if (codepoint == '\r' || codepoint == '\n') continue;
      const NtuiFontGlyph *glyph = ntui_font_manager_find_glyph(font, codepoint == '\t' ? ' ' : codepoint);
      if (glyph != NULL && glyph->width > 0.0f && glyph->height > 0.0f) glyph_count += 1;
    }
  }

  if (glyph_count == 0) {
    ntui_utf8_free(decoded);
    return 1;
  }

  int float_count = glyph_count * 6 * 4;
  float *vertices = (float *)malloc((size_t)float_count * sizeof(float));
  if (vertices == NULL) {
    ntui_utf8_free(decoded);
    return 0;
  }

  int cursor = 0;
  float baseline = baseline_y;
  for (int i = 0; i < layout->line_count; i += 1) {
    const NtuiTextLine *line = &layout->lines[i];
    float line_x = ntui_text_aligned_line_x(
        origin_x,
        content_width,
        align,
        line,
        decoded,
        decoded_count,
        font,
        scale,
        letter_spacing_px,
        word_spacing_px,
        text_indent_px);

    float pen_x = line_x + (line->start_index == 0 && text_indent_px > 0.0f ? text_indent_px : 0.0f);
    for (int j = 0; j < line->count; j += 1) {
      int decoded_index = line->start_index + j;
      if (decoded_index < 0 || decoded_index >= decoded_count) continue;
      uint32_t codepoint = decoded[decoded_index].codepoint;
      if (codepoint == '\r' || codepoint == '\n') continue;
      const NtuiFontGlyph *glyph = ntui_font_manager_find_glyph(font, codepoint == '\t' ? ' ' : codepoint);
      if (glyph == NULL) continue;

      float advance = ntui_text_glyph_advance(font, codepoint, scale, letter_spacing_px, word_spacing_px);
      if (glyph->width > 0.0f && glyph->height > 0.0f) {
        float glyph_x = pen_x + glyph->offset_x * scale;
        float glyph_y = baseline + glyph->offset_y * scale;
        float width = glyph->width * scale;
        float height = glyph->height * scale;
        float quad[] = {
            glyph_x, glyph_y, glyph->u0, glyph->v0,
            glyph_x + width, glyph_y, glyph->u1, glyph->v0,
            glyph_x + width, glyph_y + height, glyph->u1, glyph->v1,
            glyph_x, glyph_y, glyph->u0, glyph->v0,
            glyph_x + width, glyph_y + height, glyph->u1, glyph->v1,
            glyph_x, glyph_y + height, glyph->u0, glyph->v1,
        };
        memcpy(vertices + cursor, quad, sizeof(quad));
        cursor += (int)(sizeof(quad) / sizeof(float));
      }
      pen_x += advance;
    }

    baseline += effective_line_advance;
  }

  *out_vertices = vertices;
  *out_float_count = cursor;
  ntui_utf8_free(decoded);
  return 1;
}

int ntui_text_build_vertices(
    const char *text,
    const NtuiTextLayout *layout,
    float font_size_px,
    float line_height_px,
    float origin_x,
    float baseline_y,
    float content_width,
    NtuiTextAlign align,
    const NtuiFontAtlas *font,
    float **out_vertices,
    int *out_float_count) {
  NtuiTextLayoutPolicy policy = {
      .wrap_enabled = 1,
      .has_explicit_line_height = line_height_px > 0.0f,
      .has_prelaid_text_run = 0,
      .letter_spacing_px = 0.0f,
      .word_spacing_px = 0.0f,
      .text_indent_px = 0.0f,
  };
  return ntui_text_build_vertices_with_policy(
      text,
      layout,
      font_size_px,
      line_height_px,
      origin_x,
      baseline_y,
      content_width,
      align,
      font,
      out_vertices,
      out_float_count,
      &policy);
}
