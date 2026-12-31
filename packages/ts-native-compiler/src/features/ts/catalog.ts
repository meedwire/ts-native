/**
 * Canonical catalog for compiler intrinsics exposed via `native:ts`.
 */
import ts from "typescript";

export const NATIVE_TS_STRING_INTRINSICS = {
  lengthNative: "__ntsc_string_length_native",
  // A string is stored as UTF-8 and keeps two counts: `length` in UTF-16 units and byteLength in bytes. The `native`
  // reads by position (byteAt, slice, indexOf) all take BYTES; the runtime of native:string turns the units of the
  // public methods into bytes, and the text is ASCII exactly when the two counts are the same.
  byteLengthNative: "__ntsc_string_byte_length_native",
  byteAtNative: "__ntsc_string_byte_at_native",
  hashBytesNative: "__ntsc_string_hash_bytes_native",
  fromCodeUnitNative: "__ntsc_string_from_code_unit_native",
  sliceNative: "__ntsc_string_slice_native",
  // Byte buffers (Buffer, TextDecoder): a string with a copy of `length` bytes at
  // an address, and the address of a string's bytes (read-only: strings are immutable).
  fromBytesNative: "__ntsc_string_from_bytes_native",
  // `fromBytes(0, length)` is room that the caller fills; when what it wrote is text, this counts its characters.
  sealNative: "__ntsc_string_seal_native",
  // The text as it leaves the program: itself, or a copy with U+FFFD for each half of a surrogate pair (as many bytes).
  outNative: "__ntsc_string_out_native",
  dataAddressNative: "__ntsc_string_data_address_native",
  indexOfNative: "__ntsc_string_index_of_native",
  lastIndexOfNative: "__ntsc_string_last_index_of_native",
  lengthApi: "__ntsc_string_length_api",
  charCodeAtApi: "__ntsc_string_char_code_at_api",
  codePointAtApi: "__ntsc_string_code_point_at_api",
  isWellFormedApi: "__ntsc_string_is_well_formed_api",
  byteLengthApi: "__ntsc_string_byte_length_api",
  byteAtApi: "__ntsc_string_byte_at_api",
  byteSliceApi: "__ntsc_string_byte_slice_api",
  byteIndexOfApi: "__ntsc_string_byte_index_of_api",
  byteLastIndexOfApi: "__ntsc_string_byte_last_index_of_api",
  charAtApi: "__ntsc_string_char_at_api",
  sliceApi: "__ntsc_string_slice_api",
  substringApi: "__ntsc_string_substring_api",
  indexOfApi: "__ntsc_string_index_of_api",
  lastIndexOfApi: "__ntsc_string_last_index_of_api",
  startsWithApi: "__ntsc_string_starts_with_api",
  endsWithApi: "__ntsc_string_ends_with_api",
  includesApi: "__ntsc_string_includes_api",
  toLowerCaseApi: "__ntsc_string_to_lower_case_api",
  toUpperCaseApi: "__ntsc_string_to_upper_case_api",
  trimApi: "__ntsc_string_trim_api",
  trimStartApi: "__ntsc_string_trim_start_api",
  trimEndApi: "__ntsc_string_trim_end_api",
  splitApi: "__ntsc_string_split_api",
  repeatApi: "__ntsc_string_repeat_api",
  padStartApi: "__ntsc_string_pad_start_api",
  padEndApi: "__ntsc_string_pad_end_api",
  replaceApi: "__ntsc_string_replace_api",
  replaceAllApi: "__ntsc_string_replace_all_api",
  atApi: "__ntsc_string_at_api",
} as const;

export const NATIVE_TS_JSON_INTRINSICS = {
  stringifyApi: "__ntsc_json_stringify_api",
  stringifyExtendedApi: "__ntsc_json_stringify_extended_api",
  parseApi: "__ntsc_json_parse_api",
  parseReviverApi: "__ntsc_json_parse_reviver_api",
  parseTypedNative: "__ntsc_json_parse_typed_native",
  quoteStringApi: "__ntsc_json_quote_string_api",
  stringifyFailApi: "__ntsc_json_stringify_fail_api",
  valueKindApi: "__ntsc_json_value_kind_api",
  objectKeysApi: "__ntsc_json_object_keys_api",
  plainGetPropertyApi: "__ntsc_json_plain_get_property_api",
  plainSetPropertyApi: "__ntsc_json_plain_set_property_api",
  plainGetIndexApi: "__ntsc_json_plain_get_index_api",
} as const;

export const NATIVE_TS_NUMBER_INTRINSICS = {
  addNative: "__ntsc_number_add_native",
  subNative: "__ntsc_number_sub_native",
  mulNative: "__ntsc_number_mul_native",
  divNative: "__ntsc_number_div_native",
  ltNative: "__ntsc_number_lt_native",
  leNative: "__ntsc_number_le_native",
  gtNative: "__ntsc_number_gt_native",
  geNative: "__ntsc_number_ge_native",
  normalizeIntNative: "__ntsc_number_normalize_int_native",
  toStringNative: "__ntsc_number_to_string_native",
  strictEqNative: "__ntsc_value_strict_eq_native",
  strictNeNative: "__ntsc_value_strict_ne_native",
} as const;

export const NATIVE_TS_PERFORMANCE_INTRINSICS = {
  nowNative: "__ntsc_perf_now_native",
  timeOriginNative: "__ntsc_perf_time_origin_native",
  nowValue: "__ntsc_perf_now_value",
  findMark: "__ntsc_perf_find_mark",
  apiNow: "__ntsc_perf_api_now",
  apiMark: "__ntsc_perf_api_mark",
  apiMeasure: "__ntsc_perf_api_measure",
  apiClearMarks: "__ntsc_perf_api_clear_marks",
  apiClearMeasures: "__ntsc_perf_api_clear_measures",
  apiGetEntries: "__ntsc_perf_api_get_entries",
  apiGetEntriesByType: "__ntsc_perf_api_get_entries_by_type",
  apiGetEntriesByName: "__ntsc_perf_api_get_entries_by_name",
  tick: "__ntsc_performance_tick",
} as const;

export const NATIVE_TS_ARRAY_INTRINSICS = {
  pushNative: "__ntsc_array_push_native",
  popNative: "__ntsc_array_pop_native",
  atNative: "__ntsc_array_at_native",
  setNative: "__ntsc_array_set_native",
  spliceNative: "__ntsc_array_splice_native",
  isArray: "__ntsc_array_is_array",
} as const;

/**
 * Generated by lowering only (never imported): `this` of a call-bound function
 * (`bindsThis`), and the array-spread runtime (`[...xs]`, `f(...xs)`).
 */
export const NATIVE_CALL_THIS_INTRINSIC = "__ntsc_call_this";
/**
 * `__ntsc_layout_is_native<T>(value)`: whether `value` is a heap object
 * allocated with T's typed layout (its shape descriptor), with no read by name.
 * The runtimes use it to tell their own objects apart (KNOWN_ISSUES §178).
 */
export const NATIVE_LAYOUT_IS_INTRINSIC = "__ntsc_layout_is_native";
/** Rest-parameter prologue (emitter-generated): the call's argument count and stack argument `i`. */
export const NATIVE_CALL_ARGC_INTRINSIC = "__ntsc_call_argc";
export const NATIVE_CALL_STACK_ARG_INTRINSIC = "__ntsc_call_stack_arg";
export const NATIVE_ARRAY_APPEND = "__ntsc_array_append";
/** `xs.slice(i)` of the array runtime: the rest element of an array pattern. */
export const NATIVE_ARRAY_SLICE = "__ntsc_array_slice";
/** `new Array<T>(n).fill(v)`: a new list of `n` places, `v` in each. */
export const NATIVE_ARRAY_FILLED = "__ntsc_array_filled";
/** The code points of a string as an array of strings: the single decoder behind every string iteration (array runtime). */
export const NATIVE_STRING_CODE_POINTS = "__ntsc_string_code_points";
/** The same for a value that may be a string or not: what is not one is given back. */
export const NATIVE_TEXT_POINTS = "__ntsc_text_points";
/** `Math.max(...xs)` / `Math.min(...xs)`: the fold of a run-time list (array runtime). */
export const NATIVE_MATH_MAX_LIST = "__ntsc_math_max_list";
export const NATIVE_MATH_MIN_LIST = "__ntsc_math_min_list";
/** `__ntsc_seq(a, b, ...)`: evaluates in order and yields the last (per-iteration record copy). */
export const NATIVE_SEQUENCE_INTRINSIC = "__ntsc_seq";

export const NATIVE_TS_ASYNC_INTRINSICS = {
  allocFrame: "__ntsc_async_alloc_frame",
  frameLoad: "__ntsc_frame_load",
  frameStore: "__ntsc_frame_store",
  isTask: "__ntsc_async_is_task",
} as const;

export const NATIVE_TS_MAP_INTRINSICS = {
  newMap: "__ntsc_map_new",
  groupBy: "__ntsc_map_group_by",
  size: "__ntsc_map_size",
  set: "__ntsc_map_set",
  get: "__ntsc_map_get",
  has: "__ntsc_map_has",
  delete: "__ntsc_map_delete",
  clear: "__ntsc_map_clear",
  keys: "__ntsc_map_keys",
  values: "__ntsc_map_values",
  entries: "__ntsc_map_entries",
  forEach: "__ntsc_map_forEach",
  iterDone: "__ntsc_map_iter_done",
  iterValue: "__ntsc_map_iter_value",
  iterNextIndex: "__ntsc_map_iter_next_index",
  iterNext: "__ntsc_map_iter_next",
  toArray: "__ntsc_map_to_array",
  isMap: "__ntsc_map_is_map",
  isIterator: "__ntsc_map_is_iter",
  iterMore: "__ntsc_map_iter_more",
  iterTake: "__ntsc_map_iter_take",
  iteratorPrefix: "__ntsc_map",
} as const;

export const NATIVE_TS_SET_INTRINSICS = {
  newSet: "__ntsc_set_new",
  size: "__ntsc_set_size",
  add: "__ntsc_set_add",
  has: "__ntsc_set_has",
  delete: "__ntsc_set_delete",
  clear: "__ntsc_set_clear",
  keys: "__ntsc_set_keys",
  values: "__ntsc_set_values",
  entries: "__ntsc_set_entries",
  forEach: "__ntsc_set_forEach",
  iterDone: "__ntsc_set_iter_done",
  iterValue: "__ntsc_set_iter_value",
  iterNextIndex: "__ntsc_set_iter_next_index",
  iterNext: "__ntsc_set_iter_next",
  toArray: "__ntsc_set_to_array",
  isSet: "__ntsc_set_is_set",
  isIterator: "__ntsc_set_is_iter",
  iterMore: "__ntsc_set_iter_more",
  iterTake: "__ntsc_set_iter_take",
  union: "__ntsc_set_union",
  intersection: "__ntsc_set_intersection",
  difference: "__ntsc_set_difference",
  symmetricDifference: "__ntsc_set_symmetricDifference",
  isSubsetOf: "__ntsc_set_isSubsetOf",
  isSupersetOf: "__ntsc_set_isSupersetOf",
  isDisjointFrom: "__ntsc_set_isDisjointFrom",
  iteratorPrefix: "__ntsc_set",
} as const;

export const NATIVE_TS_TIME_INTRINSICS = {
  nowNative: "__ntsc_time_now_native",
  nanNative: "__ntsc_time_nan_native",
  parseNative: "__ntsc_time_parse_native",
  toIsoNative: "__ntsc_time_to_iso_native",
  toUtcStringNative: "__ntsc_time_to_utc_string_native",
  toLocalStringNative: "__ntsc_time_to_local_string_native",
  toDateStringNative: "__ntsc_time_to_date_string_native",
  toTimeStringNative: "__ntsc_time_to_time_string_native",
  toLocaleStringNative: "__ntsc_time_to_locale_string_native",
  toLocaleDateStringNative: "__ntsc_time_to_locale_date_string_native",
  toLocaleTimeStringNative: "__ntsc_time_to_locale_time_string_native",
  getPartNative: "__ntsc_time_get_part_native",
  getUtcFullYearNative: "__ntsc_time_get_utc_full_year_native",
  getUtcMonthNative: "__ntsc_time_get_utc_month_native",
  getUtcDateNative: "__ntsc_time_get_utc_date_native",
  getUtcHoursNative: "__ntsc_time_get_utc_hours_native",
  getUtcMinutesNative: "__ntsc_time_get_utc_minutes_native",
  getUtcSecondsNative: "__ntsc_time_get_utc_seconds_native",
  getUtcMillisecondsNative: "__ntsc_time_get_utc_milliseconds_native",
  getUtcDayNative: "__ntsc_time_get_utc_day_native",
  getFullYearNative: "__ntsc_time_get_full_year_native",
  getMonthNative: "__ntsc_time_get_month_native",
  getDateNative: "__ntsc_time_get_date_native",
  getHoursNative: "__ntsc_time_get_hours_native",
  getMinutesNative: "__ntsc_time_get_minutes_native",
  getSecondsNative: "__ntsc_time_get_seconds_native",
  getMillisecondsNative: "__ntsc_time_get_milliseconds_native",
  getDayNative: "__ntsc_time_get_day_native",
  getTimezoneOffsetNative: "__ntsc_time_get_timezone_offset_native",
  setPartNative: "__ntsc_time_set_part_native",
  utcFromPartsNative: "__ntsc_time_utc_from_parts_native",
  localFromPartsNative: "__ntsc_time_local_from_parts_native",
} as const;

export const NATIVE_TS_TIMER_INTRINSICS = {
  reserveNative: "__ntsc_timer_reserve_native",
  armNative: "__ntsc_timer_arm_native",
  cancelNative: "__ntsc_timer_cancel_native",
  refreshNative: "__ntsc_timer_refresh_native",
  popReadyNative: "__ntsc_timer_pop_ready_native",
  waitReadyOrEmptyNative: "__ntsc_timer_wait_ready_or_empty_native",
  activeCountNative: "__ntsc_timer_active_count_native",
  clockNative: "__ntsc_timer_clock_native",
  shutdownNative: "__ntsc_timer_shutdown_native",
} as const;

// native:mem — raw pointer load/store lane (systems programming primitive for
// the self-hosted runtime). Lowered inline in the emitter to sized loads/stores;
// no C runtime symbol backs these. Integer reads box to tagged-int Values (which
// stay allocation-free and hold up to 61 signed bits — sufficient for pointers,
// sizes and monotonic-ns timestamps); readUsize of a value above 2^61 is lossy
// until the raw usize lane lands.
export const NATIVE_TS_MEM_INTRINSICS = {
  readU8Native: "__ntsc_mem_read_u8_native",
  readI8Native: "__ntsc_mem_read_i8_native",
  readU16Native: "__ntsc_mem_read_u16_native",
  readI16Native: "__ntsc_mem_read_i16_native",
  readU32Native: "__ntsc_mem_read_u32_native",
  readI32Native: "__ntsc_mem_read_i32_native",
  readF32Native: "__ntsc_mem_read_f32_native",
  readF64Native: "__ntsc_mem_read_f64_native",
  readUsizeNative: "__ntsc_mem_read_usize_native",
  writeU8Native: "__ntsc_mem_write_u8_native",
  writeI8Native: "__ntsc_mem_write_i8_native",
  writeU16Native: "__ntsc_mem_write_u16_native",
  writeI16Native: "__ntsc_mem_write_i16_native",
  writeU32Native: "__ntsc_mem_write_u32_native",
  writeI32Native: "__ntsc_mem_write_i32_native",
  writeF32Native: "__ntsc_mem_write_f32_native",
  writeF64Native: "__ntsc_mem_write_f64_native",
  writeUsizeNative: "__ntsc_mem_write_usize_native",
  // A pointer, whole: a number holds 61 bits of it, and a foreign handle written as a number is the address of its box.
  readPtrNative: "__ntsc_mem_read_ptr_native",
  writePtrNative: "__ntsc_mem_write_ptr_native",
  copyNative: "__ntsc_mem_copy_native",
  fillNative: "__ntsc_mem_fill_native",
  // Convert a pointer Value (a boxed foreign handle from malloc/mmap, or already
  // an address) to its raw address as a tagged-int usize, so it can be used in
  // pointer arithmetic (base + offset) and passed back to mem.*/FFI.
  addrNative: "__ntsc_mem_addr_native",
  // Bytes in a pointer/usize of the compilation target (4 on ARMv7, 8 on the
  // 64-bit backends): lets systems code lay out C structs per target.
  wordBytesNative: "__ntsc_mem_word_bytes_native",
  // Address of a heap Value (object, string, array) as a tagged-int usize: the
  // object runtime reads and writes heap headers through mem.* with it.
  valueAddressNative: "__ntsc_mem_value_address_native",
  // A block of the heap with that many bytes, header included, as a Value: whoever asks fills all of it before anything else is allocated.
  heapBlockNative: "__ntsc_mem_heap_block_native",
} as const;

/** Native u32 operations are explicit and never change ordinary Number arithmetic. */
export const NATIVE_TS_U32_INTRINSICS = {
  from: "__ntsc_u32_from_native",
  to: "__ntsc_u32_to_native",
  add: "__ntsc_u32_add_native",
  sub: "__ntsc_u32_sub_native",
  mul: "__ntsc_u32_mul_native",
  and: "__ntsc_u32_and_native",
  or: "__ntsc_u32_or_native",
  xor: "__ntsc_u32_xor_native",
  shl: "__ntsc_u32_shl_native",
  ushr: "__ntsc_u32_ushr_native",
  eq: "__ntsc_u32_eq_native",
  lt: "__ntsc_u32_lt_native",
  le: "__ntsc_u32_le_native",
  gt: "__ntsc_u32_gt_native",
  ge: "__ntsc_u32_ge_native",
} as const;

/**
 * `new Error(message)` with a non-literal message: a call, so every IR pass
 * transforms (and the emitter evaluates) the message expression.
 */
export const NATIVE_TS_ERROR_INTRINSICS = {
  withMessage: "__ntsc_error_with_message_native",
} as const;

/**
 * The built-in error constructors. A native error object keeps its constructor's
 * index in the heap header flags, so `e instanceof TypeError` does not depend on
 * `e.name`, which the program may change.
 */
export const NATIVE_BUILTIN_ERRORS = [
  "Error",
  "TypeError",
  "RangeError",
  "SyntaxError",
  "ReferenceError",
  "EvalError",
  "URIError",
  "AggregateError",
  "SuppressedError",
] as const;

export function builtinErrorIndex(name: string): number {
  return (NATIVE_BUILTIN_ERRORS as readonly string[]).indexOf(name);
}

/** Base classes that `class X extends TypeError` extends: `__ntsc_<Name>` in the error prelude. */
export function builtinErrorBaseClass(name: string): string {
  return `__ntsc_${name}`;
}

/**
 * Hardware cipher/hash kernels of `native:crypto`, emitted as local assembly
 * helpers only when used. `has*` report the running CPU; the kernels take raw
 * pointers and byte lengths and never allocate.
 */
export const NATIVE_TS_CRYPTO_INTRINSICS = {
  hasAes: "__ntsc_crypto_has_aes_native",
  hasSha256: "__ntsc_crypto_has_sha256_native",
  aes128ExpandKey: "__ntsc_crypto_aes128_expand_key_native",
  aes128EncryptBlock: "__ntsc_crypto_aes128_encrypt_block_native",
  aes128Ctr: "__ntsc_crypto_aes128_ctr_native",
  ghash: "__ntsc_crypto_ghash_native",
  sha256Blocks: "__ntsc_crypto_sha256_blocks_native",
} as const;

// native:ffi foreign.addressOf(fn) / foreign.symbolAddress("name") — resolve a
// function or extern symbol to its address as a raw usize. Lowered inline via
// loadGlobalAddress; used to pass a TS abi.c export to pthread_create and
// to read runtime data symbols (e.g. ntsc_gc_roots_start).
export const NATIVE_TS_FOREIGN_INTRINSICS = {
  addressOfNative: "__ntsc_foreign_address_of_native",
  symbolAddressNative: "__ntsc_foreign_symbol_address_native",
} as const;

export const NATIVE_TS_EXPORTS = [
  ...Object.values(NATIVE_TS_STRING_INTRINSICS),
  ...Object.values(NATIVE_TS_JSON_INTRINSICS),
  ...Object.values(NATIVE_TS_NUMBER_INTRINSICS),
  ...Object.values(NATIVE_TS_PERFORMANCE_INTRINSICS),
  ...Object.values(NATIVE_TS_ARRAY_INTRINSICS),
  ...Object.values(NATIVE_TS_ASYNC_INTRINSICS),
  ...Object.values(NATIVE_TS_MAP_INTRINSICS).filter((value) => value.startsWith("__ntsc_")),
  ...Object.values(NATIVE_TS_SET_INTRINSICS).filter((value) => value.startsWith("__ntsc_")),
  ...Object.values(NATIVE_TS_TIME_INTRINSICS),
  ...Object.values(NATIVE_TS_TIMER_INTRINSICS),
  ...Object.values(NATIVE_TS_MEM_INTRINSICS),
  ...Object.values(NATIVE_TS_U32_INTRINSICS),
  ...Object.values(NATIVE_TS_CRYPTO_INTRINSICS),
  ...Object.values(NATIVE_TS_ERROR_INTRINSICS),
  ...Object.values(NATIVE_TS_FOREIGN_INTRINSICS),
] as const;

const NATIVE_TS_EXPORT_SET = new Set<string>(NATIVE_TS_EXPORTS);

export interface NativeTsBindings {
  hasNativeTs: boolean;
}

export function isNativeTsExport(name: string): boolean {
  return NATIVE_TS_EXPORT_SET.has(name);
}

export function collectNativeTsBindings(sourceFile: ts.SourceFile): NativeTsBindings {
  const bindings: NativeTsBindings = { hasNativeTs: false };
  ts.forEachChild(sourceFile, (node) => {
    if (!ts.isImportDeclaration(node)) return;
    const spec = node.moduleSpecifier;
    if (!ts.isStringLiteral(spec) || spec.text !== "native:ts") return;
    bindings.hasNativeTs = true;
  });
  return bindings;
}

export function collectGlobalNativeTsBindings(program: ts.Program): NativeTsBindings {
  const result: NativeTsBindings = { hasNativeTs: false };
  for (const sf of program.getSourceFiles()) {
    if (sf.isDeclarationFile) continue;
    if (collectNativeTsBindings(sf).hasNativeTs) {
      result.hasNativeTs = true;
      break;
    }
  }
  return result;
}

/** `a ** b` and `a **= b` are Number::exponentiate, a function of the globals runtime. */
export const NATIVE_POW_RUNTIME = "__ntsc_math_pow";

/**
 * `a[k] op= v` (`??=`, `||=`, `&&=`) whose object or key must be evaluated once: `[object, key, operator, value]`
 * (llvm/emitter/logical-member.ts). A call, so that no branch emitter takes the read and the write apart.
 */
export const NATIVE_LOGICAL_MEMBER_INTRINSIC = "__ntsc_logical_member";
