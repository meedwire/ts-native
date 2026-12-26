#pragma once

#include "font_manager.h"

typedef enum NtuiTextAlign {
  NTUI_TEXT_ALIGN_START = 0,
  NTUI_TEXT_ALIGN_LEFT = 1,
  NTUI_TEXT_ALIGN_CENTER = 2,
  NTUI_TEXT_ALIGN_RIGHT = 3,
  NTUI_TEXT_ALIGN_END = 4,
} NtuiTextAlign;

typedef struct NtuiTextLine {
  int start_index;
  int count;
  float width_px;
} NtuiTextLine;

typedef struct NtuiTextLayout {
  NtuiTextLine *lines;
  int line_count;
  float width_px;
  float height_px;
} NtuiTextLayout;

typedef struct NtuiTextLayoutPolicy {
  int wrap_enabled;
  int has_explicit_line_height;
  int has_prelaid_text_run;
  float letter_spacing_px;
  float word_spacing_px;
  float text_indent_px;
} NtuiTextLayoutPolicy;

NtuiTextAlign ntui_text_align_from_string(const char *value);
NtuiTextAlign ntui_text_align_from_string_with_direction(const char *value, const char *direction);
float ntui_text_default_line_height(const NtuiFontAtlas *font, float font_size_px);
int ntui_text_layout_build(
    const char *text,
    float font_size_px,
    float line_height_px,
    float max_width_px,
    int wrap_enabled,
    const NtuiFontAtlas *font,
    NtuiTextLayout *out_layout);
int ntui_text_layout_build_with_policy(
    const char *text,
    float font_size_px,
    float line_height_px,
    float max_width_px,
    const NtuiTextLayoutPolicy *policy,
    const NtuiFontAtlas *font,
    NtuiTextLayout *out_layout);
void ntui_text_layout_destroy(NtuiTextLayout *layout);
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
    int *out_float_count);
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
    const NtuiTextLayoutPolicy *policy);
