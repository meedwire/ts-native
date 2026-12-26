#pragma once

#include "font_types.h"

#define NTUI_FONT_MANAGER_CAPACITY 16

typedef struct NtuiFontManager {
  NtuiFontAtlas *fonts[NTUI_FONT_MANAGER_CAPACITY];
  int font_count;
  NtuiFontAtlas *default_font;
} NtuiFontManager;

void ntui_font_manager_init(NtuiFontManager *manager);
void ntui_font_manager_destroy(NtuiFontManager *manager);
void ntui_font_manager_reset_textures(NtuiFontManager *manager);
int ntui_font_manager_register_path(
    NtuiFontManager *manager,
    const char *family,
    const char *font_path,
    int weight,
    const char *style);
NtuiFontAtlas *ntui_font_manager_load_path(
    NtuiFontManager *manager,
    const char *family,
    const char *font_path,
    int weight,
    const char *style);

/* Bake com base/dimensoes explicitas (baker de build): faces de display que
 * renderizam acima de 48px fisicos no device precisam de atlas maior — upscale
 * linear borra o glifo. */
NtuiFontAtlas *ntui_font_manager_load_path_sized(
    NtuiFontManager *manager,
    const char *family,
    const char *font_path,
    int weight,
    const char *style,
    float base_px,
    int atlas_w,
    int atlas_h);
NtuiFontAtlas *ntui_font_manager_get_font(
    NtuiFontManager *manager,
    const char *family,
    int weight,
    const char *style);
const NtuiFontGlyph *ntui_font_manager_find_glyph(const NtuiFontAtlas *font, uint32_t codepoint);
