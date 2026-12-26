#include "utf8.h"

#include <stddef.h>
#include <stdlib.h>
#include <string.h>

uint32_t ntui_utf8_next(const char **cursor) {
  const unsigned char *input = (const unsigned char *)*cursor;
  if (*input == 0) return 0;
  if ((*input & 0x80U) == 0) {
    *cursor += 1;
    return *input;
  }
  if ((*input & 0xe0U) == 0xc0U && input[1] != 0) {
    uint32_t value = ((uint32_t)(input[0] & 0x1fU) << 6) | (uint32_t)(input[1] & 0x3fU);
    *cursor += 2;
    return value;
  }
  if ((*input & 0xf0U) == 0xe0U && input[1] != 0 && input[2] != 0) {
    uint32_t value = ((uint32_t)(input[0] & 0x0fU) << 12) |
                     ((uint32_t)(input[1] & 0x3fU) << 6) |
                     (uint32_t)(input[2] & 0x3fU);
    *cursor += 3;
    return value;
  }
  if ((*input & 0xf8U) == 0xf0U && input[1] != 0 && input[2] != 0 && input[3] != 0) {
    uint32_t value = ((uint32_t)(input[0] & 0x07U) << 18) |
                     ((uint32_t)(input[1] & 0x3fU) << 12) |
                     ((uint32_t)(input[2] & 0x3fU) << 6) |
                     (uint32_t)(input[3] & 0x3fU);
    *cursor += 4;
    return value;
  }
  *cursor += 1;
  return (uint32_t)'?';
}

int ntui_utf8_decode(const char *text, NtuiDecodedCodepoint **out_items, int *out_count) {
  size_t length = text == NULL ? 0 : strlen(text);
  if (text == NULL || length == 0) {
    *out_items = NULL;
    *out_count = 0;
    return 1;
  }
  NtuiDecodedCodepoint *items = (NtuiDecodedCodepoint *)calloc(length, sizeof(NtuiDecodedCodepoint));
  if (items == NULL) return 0;

  int count = 0;
  int index = 0;
  while (text[index] != 0) {
    const char *cursor = text + index;
    uint32_t codepoint = ntui_utf8_next(&cursor);
    int consumed = (int)(cursor - (text + index));
    if (consumed <= 0) consumed = 1;
    items[count].codepoint = codepoint;
    items[count].byte_start = index;
    items[count].byte_length = consumed;
    count += 1;
    index += consumed;
  }

  *out_items = items;
  *out_count = count;
  return 1;
}

void ntui_utf8_free(NtuiDecodedCodepoint *items) {
  if (items != NULL) free(items);
}
