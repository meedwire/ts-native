#include "host-phase0.h"

int64_t ffi_i64_echo(int64_t value) {
  return value;
}

double ffi_f64_echo(double value) {
  return value;
}

ffi_phase0_pair_i32 ffi_struct_pair_i32_identity(ffi_phase0_pair_i32 value) {
  return value;
}

int32_t ffi_phase0_global_counter = 7;

int32_t ffi_sum_i32(const int32_t* values, int32_t length) {
  int32_t total = 0;
  for (int32_t index = 0; index < length; index += 1) {
    total += values[index];
  }
  return total;
}

int32_t ffi_sum9_i32(
  int32_t a,
  int32_t b,
  int32_t c,
  int32_t d,
  int32_t e,
  int32_t f,
  int32_t g,
  int32_t h,
  int32_t i
) {
  return a + b + c + d + e + f + g + h + i;
}

float ffi_sum9_f32_scaled(
  float a,
  float b,
  float c,
  float d,
  float e,
  float f,
  float g,
  float h,
  float i
) {
  return (a + b + c + d + e + f + g + h + i) * 10.0f;
}

double ffi_mix_gp_fp_abi(
  int32_t a,
  double b,
  int32_t c,
  double d,
  int32_t e,
  double f,
  int32_t g,
  double h,
  int32_t i,
  double j
) {
  return (double)(a + c + e + g + i) + b + d + f + h + j;
}

const char* ffi_expect_utf8(const char* value) {
  return value;
}

void* ffi_expect_ts_string_ref_shape(void* value) {
  return value;
}

int32_t ffi_call_i32_callback(ffi_phase0_i32_callback callback, int32_t value) {
  return callback ? callback(value) : value;
}
