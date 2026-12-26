#pragma once

#include <stdint.h>

typedef struct NtuiDecodedCodepoint {
  uint32_t codepoint;
  int byte_start;
  int byte_length;
} NtuiDecodedCodepoint;

uint32_t ntui_utf8_next(const char **cursor);
int ntui_utf8_decode(const char *text, NtuiDecodedCodepoint **out_items, int *out_count);
void ntui_utf8_free(NtuiDecodedCodepoint *items);
