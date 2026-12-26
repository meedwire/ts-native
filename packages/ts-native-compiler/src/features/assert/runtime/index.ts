/**
 * native:assert — Node's `assert`. `assert(value)` is `assert.ok(value)`; the
 * feature's transform turns `assert.member(...)` / `assert.strict.member(...)`
 * of the default import into calls of the functions below.
 *
 * Object comparison reads the OWN enumerable keys (`Object.keys`: not a class
 * instance's methods nor its internal `__class`) and the values by name, so it
 * sees properties added after creation too; typed arrays, Buffers and
 * ArrayBuffers compare their bytes, as in Node. RegExp validation is not
 * available yet: ts-native has no regular expressions.
 */
import { mem } from "native:mem";
import {
  __ntsc_json_plain_get_index_api,
  __ntsc_json_plain_get_property_api,
  __ntsc_json_value_kind_api,
} from "native:ts";

const __NTSC_ASSERT_KIND_STRING = 4;
const __NTSC_ASSERT_KIND_OBJECT = 6;
const __NTSC_ASSERT_KIND_ARRAY = 7;

interface __NtscAssertionErrorOptions {
  message?: string;
  actual?: unknown;
  expected?: unknown;
  operator?: string;
}

class __ntsc_assert_AssertionError extends Error {
  code: string;
  actual: unknown;
  expected: unknown;
  operator: string;
  generatedMessage: boolean;
  constructor(options: __NtscAssertionErrorOptions) {
    super(options.message === undefined ? "Failed" : options.message);
    this.name = "AssertionError";
    this.generatedMessage = options.message === undefined;
    this.code = "ERR_ASSERTION";
    this.actual = options.actual;
    this.expected = options.expected;
    this.operator = options.operator === undefined ? "fail" : options.operator;
  }
}

function __ntsc_assert_inspect(value: unknown, depth: number): string {
  if (typeof value === "string") return "'" + value + "'";
  if (value === undefined) return "undefined";
  if (value === null) return "null";
  const kind = __ntsc_json_value_kind_api(value);
  if (kind === __NTSC_ASSERT_KIND_ARRAY) {
    if (depth > 2) return "[Array]";
    const length = (value as unknown[]).length;
    let text = "[";
    let index = 0;
    while (index < length) {
      text = text + (index === 0 ? " " : ", ") + __ntsc_assert_inspect(__ntsc_json_plain_get_index_api(value, index), depth + 1);
      index += 1;
    }
    return length === 0 ? "[]" : text + " ]";
  }
  if (kind === __NTSC_ASSERT_KIND_OBJECT) {
    if (depth > 2) return "[Object]";
    const view = __ntsc_assert_view_kind(value);
    if (view !== __NTSC_ASSERT_NOT_VIEW) return __ntsc_assert_inspect_bytes(value);
    const keys = Object.keys(value as object);
    if (keys.length === 0) return "{}";
    let text = "{";
    let index = 0;
    while (index < keys.length) {
      const key = keys[index]!;
      text = text + (index === 0 ? " " : ", ") + key + ": " +
        __ntsc_assert_inspect(__ntsc_json_plain_get_property_api(value, key), depth + 1);
      index += 1;
    }
    return text + " }";
  }
  if (typeof value === "function") return "[Function]";
  return "" + value;
}

function __ntsc_assert_message(message: string | Error | undefined, fallback: string): string {
  if (message === undefined) return fallback;
  if (typeof message === "string") return message;
  return message.message;
}

function __ntsc_assert_object_is(actual: unknown, expected: unknown): boolean {
  if (typeof actual === "number" && typeof expected === "number") {
    if (actual !== actual) return expected !== expected;
    if (actual === 0 && expected === 0) return 1 / actual === 1 / expected;
    return actual === expected;
  }
  return actual === expected;
}

/** `==` of assert.equal: NaN equals NaN, null equals undefined. */
function __ntsc_assert_loose(actual: unknown, expected: unknown): boolean {
  if (actual === expected) return true;
  if ((actual === null || actual === undefined) && (expected === null || expected === undefined)) return true;
  if (typeof actual === "number" && typeof expected === "number") return actual !== actual && expected !== expected;
  if (typeof actual === "number" && typeof expected === "string") return actual === Number(expected);
  if (typeof actual === "string" && typeof expected === "number") return Number(actual) === expected;
  if (typeof actual === "boolean") return __ntsc_assert_loose(actual ? 1 : 0, expected);
  if (typeof expected === "boolean") return __ntsc_assert_loose(actual, expected ? 1 : 0);
  return false;
}

const __NTSC_ASSERT_NOT_VIEW = -1;
const __NTSC_ASSERT_ARRAY_BUFFER = 100;

/** A typed array's element kind, __NTSC_ASSERT_ARRAY_BUFFER for an ArrayBuffer, or __NTSC_ASSERT_NOT_VIEW. */
function __ntsc_assert_view_kind(value: unknown): number {
  if (__ntsc_json_value_kind_api(value) !== __NTSC_ASSERT_KIND_OBJECT) return __NTSC_ASSERT_NOT_VIEW;
  const address = __ntsc_json_plain_get_property_api<unknown>(value, "__ntsc_address");
  const length = __ntsc_json_plain_get_property_api<unknown>(value, "byteLength");
  if (typeof address !== "number" || typeof length !== "number") return __NTSC_ASSERT_NOT_VIEW;
  const kind = __ntsc_json_plain_get_property_api<unknown>(value, "__ntsc_kind");
  return typeof kind === "number" ? kind : __NTSC_ASSERT_ARRAY_BUFFER;
}

function __ntsc_assert_byte_length(value: unknown): number {
  return __ntsc_json_plain_get_property_api<number>(value, "byteLength");
}

function __ntsc_assert_byte_address(value: unknown): number {
  return __ntsc_json_plain_get_property_api<number>(value, "__ntsc_address");
}

function __ntsc_assert_same_bytes(actual: unknown, expected: unknown): boolean {
  const length = __ntsc_assert_byte_length(actual);
  if (length !== __ntsc_assert_byte_length(expected)) return false;
  const left = __ntsc_assert_byte_address(actual);
  const right = __ntsc_assert_byte_address(expected);
  let index = 0;
  while (index < length) {
    if (mem.readU8(left, index) !== mem.readU8(right, index)) return false;
    index += 1;
  }
  return true;
}

/** Bytes as Node shows a Buffer: `<Buffer 68 69>` (50 at most). */
function __ntsc_assert_inspect_bytes(value: unknown): string {
  const length = __ntsc_assert_byte_length(value);
  const address = __ntsc_assert_byte_address(value);
  const digits = "0123456789abcdef";
  let text = "<Buffer";
  let index = 0;
  while (index < length && index < 50) {
    const byte = mem.readU8(address, index);
    text = text + " " + digits.charAt(Math.floor(byte / 16)) + digits.charAt(byte % 16);
    index += 1;
  }
  if (length > 50) text = text + " ... " + (length - 50) + " more bytes";
  return text + ">";
}

function __ntsc_assert_deep(actual: unknown, expected: unknown, strict: boolean, depth: number): boolean {
  if (strict ? __ntsc_assert_object_is(actual, expected) : __ntsc_assert_loose(actual, expected)) return true;
  if (depth > 64) return false;
  if (actual === null || expected === null || actual === undefined || expected === undefined) return false;
  const actualKind = __ntsc_json_value_kind_api(actual);
  const expectedKind = __ntsc_json_value_kind_api(expected);
  if (actualKind === __NTSC_ASSERT_KIND_ARRAY && expectedKind === __NTSC_ASSERT_KIND_ARRAY) {
    const length = (actual as unknown[]).length;
    if (length !== (expected as unknown[]).length) return false;
    let index = 0;
    while (index < length) {
      if (!__ntsc_assert_deep(__ntsc_json_plain_get_index_api(actual, index), __ntsc_json_plain_get_index_api(expected, index), strict, depth + 1)) {
        return false;
      }
      index += 1;
    }
    return true;
  }
  if (actualKind === __NTSC_ASSERT_KIND_OBJECT && expectedKind === __NTSC_ASSERT_KIND_OBJECT) {
    // Strict equality wants the same class (Node: the same prototype).
    if (strict && __ntsc_json_plain_get_property_api<unknown>(actual, "__class") !== __ntsc_json_plain_get_property_api<unknown>(expected, "__class")) {
      return false;
    }
    const actualView = __ntsc_assert_view_kind(actual);
    const expectedView = __ntsc_assert_view_kind(expected);
    if (actualView !== __NTSC_ASSERT_NOT_VIEW || expectedView !== __NTSC_ASSERT_NOT_VIEW) {
      return actualView === expectedView && __ntsc_assert_same_bytes(actual, expected);
    }
    const actualKeys = Object.keys(actual as object);
    const expectedKeys = Object.keys(expected as object);
    if (actualKeys.length !== expectedKeys.length) return false;
    let index = 0;
    while (index < expectedKeys.length) {
      const key = expectedKeys[index]!;
      if (!__ntsc_assert_has_key(actualKeys, key)) return false;
      if (!__ntsc_assert_deep(__ntsc_json_plain_get_property_api(actual, key), __ntsc_json_plain_get_property_api(expected, key), strict, depth + 1)) {
        return false;
      }
      index += 1;
    }
    return true;
  }
  return false;
}

function __ntsc_assert_has_key(keys: string[], key: string): boolean {
  let index = 0;
  while (index < keys.length) {
    if (keys[index] === key) return true;
    index += 1;
  }
  return false;
}

function __ntsc_assert_fail_with(message: string | Error | undefined, fallback: string, actual: unknown, expected: unknown, operator: string): never {
  if (message !== undefined && typeof message !== "string") throw message;
  throw new __ntsc_assert_AssertionError({
    message: __ntsc_assert_message(message, fallback),
    actual: actual,
    expected: expected,
    operator: operator,
  });
}

function __ntsc_assert_ok(value: unknown, message?: string | Error): void {
  if (!value) {
    __ntsc_assert_fail_with(message, "The expression evaluated to a falsy value:\n\n  assert.ok(" + __ntsc_assert_inspect(value, 0) + ")\n", value, true, "==");
  }
}

function __ntsc_assert_equal(actual: unknown, expected: unknown, message?: string | Error): void {
  if (!__ntsc_assert_loose(actual, expected)) {
    __ntsc_assert_fail_with(message, __ntsc_assert_inspect(actual, 0) + " == " + __ntsc_assert_inspect(expected, 0), actual, expected, "==");
  }
}

function __ntsc_assert_notEqual(actual: unknown, expected: unknown, message?: string | Error): void {
  if (__ntsc_assert_loose(actual, expected)) {
    __ntsc_assert_fail_with(message, __ntsc_assert_inspect(actual, 0) + " != " + __ntsc_assert_inspect(expected, 0), actual, expected, "!=");
  }
}

function __ntsc_assert_strictEqual(actual: unknown, expected: unknown, message?: string | Error): void {
  if (!__ntsc_assert_object_is(actual, expected)) {
    __ntsc_assert_fail_with(message,
      "Expected values to be strictly equal:\n\n" + __ntsc_assert_inspect(actual, 0) + " !== " + __ntsc_assert_inspect(expected, 0) + "\n",
      actual, expected, "strictEqual");
  }
}

function __ntsc_assert_notStrictEqual(actual: unknown, expected: unknown, message?: string | Error): void {
  if (__ntsc_assert_object_is(actual, expected)) {
    __ntsc_assert_fail_with(message, "Expected \"actual\" to be strictly unequal to: " + __ntsc_assert_inspect(expected, 0), actual, expected, "notStrictEqual");
  }
}

function __ntsc_assert_deepEqual(actual: unknown, expected: unknown, message?: string | Error): void {
  if (!__ntsc_assert_deep(actual, expected, false, 0)) {
    __ntsc_assert_fail_with(message, "Expected values to be loosely deep-equal:\n\n" + __ntsc_assert_inspect(actual, 0) + "\n\nshould loosely deep-equal\n\n" + __ntsc_assert_inspect(expected, 0), actual, expected, "deepEqual");
  }
}

function __ntsc_assert_notDeepEqual(actual: unknown, expected: unknown, message?: string | Error): void {
  if (__ntsc_assert_deep(actual, expected, false, 0)) {
    __ntsc_assert_fail_with(message, "\"actual\" deepEqual \"expected\"", actual, expected, "notDeepEqual");
  }
}

function __ntsc_assert_deepStrictEqual(actual: unknown, expected: unknown, message?: string | Error): void {
  if (!__ntsc_assert_deep(actual, expected, true, 0)) {
    __ntsc_assert_fail_with(message, "Expected values to be strictly deep-equal:\n" + __ntsc_assert_inspect(actual, 0) + "\n\nshould equal\n\n" + __ntsc_assert_inspect(expected, 0), actual, expected, "deepStrictEqual");
  }
}

function __ntsc_assert_notDeepStrictEqual(actual: unknown, expected: unknown, message?: string | Error): void {
  if (__ntsc_assert_deep(actual, expected, true, 0)) {
    __ntsc_assert_fail_with(message, "Expected \"actual\" not to be strictly deep-equal to: " + __ntsc_assert_inspect(expected, 0), actual, expected, "notDeepStrictEqual");
  }
}

function __ntsc_assert_fail(message?: string | Error): never {
  return __ntsc_assert_fail_with(message, "Failed", undefined, undefined, "fail");
}

function __ntsc_assert_ifError(value: unknown): void {
  if (value === null || value === undefined) return;
  let text = "";
  if (typeof value === "string") text = value;
  else if (__ntsc_json_value_kind_api(value) === __NTSC_ASSERT_KIND_OBJECT) {
    const message = __ntsc_json_plain_get_property_api(value, "message");
    text = typeof message === "string" ? message : __ntsc_assert_inspect(value, 0);
  } else text = __ntsc_assert_inspect(value, 0);
  throw new __ntsc_assert_AssertionError({
    message: "ifError got unwanted exception: " + text,
    actual: value,
    expected: null,
    operator: "ifError",
  });
}

// --- RegExp (recognized by its marker: assert does not import the regexp runtime) ---

function __ntsc_assert_is_regexp(value: unknown): boolean {
  return __ntsc_json_value_kind_api(value) === __NTSC_ASSERT_KIND_OBJECT &&
    __ntsc_json_plain_get_property_api<unknown>(value, "__ntsc_regexp") === true;
}

function __ntsc_assert_regexp_test(regexp: unknown, text: string): boolean {
  const test = __ntsc_json_plain_get_property_api<unknown>(regexp, "test");
  return (test as (input: string) => boolean).call(regexp, text);
}

function __ntsc_assert_regexp_text(regexp: unknown): string {
  return "/" + __ntsc_json_plain_get_property_api<string>(regexp, "source") + "/" + __ntsc_json_plain_get_property_api<string>(regexp, "flags");
}

/** String(value) for the values assert matches against a RegExp. */
function __ntsc_assert_text(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Error) return value.message.length > 0 ? value.name + ": " + value.message : value.name;
  return __ntsc_assert_inspect(value, 0);
}

function __ntsc_assert_match(input: unknown, regexp: unknown, message?: string | Error): void {
  __ntsc_assert_match_with(input, regexp, message, true);
}

function __ntsc_assert_doesNotMatch(input: unknown, regexp: unknown, message?: string | Error): void {
  __ntsc_assert_match_with(input, regexp, message, false);
}

function __ntsc_assert_match_with(input: unknown, regexp: unknown, message: string | Error | undefined, wanted: boolean): void {
  if (!__ntsc_assert_is_regexp(regexp)) {
    const error = new TypeError("The \"regexp\" argument must be an instance of RegExp.");
    (error as unknown as Record<string, unknown>).code = "ERR_INVALID_ARG_TYPE";
    throw error;
  }
  const operator = wanted ? "match" : "doesNotMatch";
  if (typeof input !== "string") {
    __ntsc_assert_fail_with(message, "The \"string\" argument must be of type string. Received type " + typeof input + " (" + __ntsc_assert_inspect(input, 0) + ")", input, regexp, operator);
  }
  if (__ntsc_assert_regexp_test(regexp, input as string) === wanted) return;
  const lead = wanted ? "The input did not match the regular expression " : "The input was expected to not match the regular expression ";
  __ntsc_assert_fail_with(message, lead + __ntsc_assert_regexp_text(regexp) + ". Input:\n\n" + __ntsc_assert_inspect(input, 0) + "\n", input, regexp, operator);
}

/**
 * The thrown value against `expected`: a validation function (true passes), a
 * RegExp tested against String(thrown), or an object whose every key must be
 * deep-strictly equal on the thrown value (a RegExp value tests a string key).
 */
type __NtscAssertClass = new (...args: never[]) => unknown;

/** A class object (its `__classKind`), not a plain function. */
function __ntsc_assert_is_class(value: unknown): boolean {
  return typeof value === "function" && __ntsc_json_plain_get_property_api(value, "__classKind") === "class";
}

/**
 * `value instanceof klass` for a class received as a value. The base class a
 * built-in error is (`TypeError` as a value) carries the built-in's index: a
 * native error matches by its own index (any of them is an Error).
 */
function __ntsc_assert_instance_of(value: unknown, klass: unknown): boolean {
  // Only the prelude's own base class: a subclass inherits the static index.
  const own = ("" + __ntsc_json_plain_get_property_api(klass, "__className")).startsWith("__ntsc_");
  const index = own ? __ntsc_json_plain_get_property_api(klass, "__ntsc_builtin_index") : undefined;
  if (typeof index === "number" && value instanceof Error) {
    const builtin = __ntsc_json_plain_get_property_api(value, "__builtin");
    if (typeof builtin === "number") return index === 0 || builtin === index;
  }
  return value instanceof (klass as __NtscAssertClass);
}

/** A class's name as Node prints it (`__ntsc_TypeError` is the built-in TypeError). */
function __ntsc_assert_class_name(klass: unknown): string {
  const name = "" + __ntsc_json_plain_get_property_api(klass, "__className");
  return name.startsWith("__ntsc_") ? name.slice(7) : name;
}

/** The constructor name of a thrown value: a class instance's class, a native error's name. */
function __ntsc_assert_received_name(value: unknown): string {
  if (typeof value !== "object" || value === null) return typeof value;
  const klass = __ntsc_json_plain_get_property_api(value, "__class");
  if (klass !== undefined && klass !== null) return __ntsc_assert_class_name(klass);
  const name = __ntsc_json_plain_get_property_api(value, "name");
  return typeof name === "string" ? name : "Object";
}

function __ntsc_assert_validate(thrown: unknown, expected: unknown, message: string | undefined, operator: string): void {
  if (expected === undefined) return;
  // A class: the error must be an instance of it (Node's expectedException).
  if (__ntsc_assert_is_class(expected)) {
    if (__ntsc_assert_instance_of(thrown, expected)) return;
    const thrownMessage = typeof thrown === "object" && thrown !== null ? __ntsc_json_plain_get_property_api(thrown, "message") : undefined;
    __ntsc_assert_fail_with(message,
      "The error is expected to be an instance of \"" + __ntsc_assert_class_name(expected) + "\". Received \"" + __ntsc_assert_received_name(thrown) + "\"" +
        (typeof thrownMessage === "string" ? "\n\nError message:\n\n" + thrownMessage : ""),
      thrown, expected, operator);
  }
  if (typeof expected === "function") {
    const validate = expected as (error: unknown) => unknown;
    if (validate(thrown) === true) return;
    __ntsc_assert_fail_with(message, "The validation function is expected to return \"true\". Received false", thrown, expected, operator);
  }
  if (__ntsc_assert_is_regexp(expected)) {
    const text = __ntsc_assert_text(thrown);
    if (__ntsc_assert_regexp_test(expected, text)) return;
    __ntsc_assert_fail_with(message, "The input did not match the regular expression " + __ntsc_assert_regexp_text(expected) + ". Input:\n\n" + __ntsc_assert_inspect(text, 0) + "\n", thrown, expected, operator);
  }
  if (__ntsc_json_value_kind_api(expected) !== __NTSC_ASSERT_KIND_OBJECT) {
    __ntsc_assert_fail_with(message, "The \"validate\" argument must be of type RegExp or Function or an instance of Object.", thrown, expected, operator);
  }
  const keys = Object.keys(expected as object);
  // Errors are objects too (their own heap kind): read their keys like any object's.
  const readable = typeof thrown === "object" && thrown !== null;
  let index = 0;
  while (index < keys.length) {
    const key = keys[index]!;
    const want = __ntsc_json_plain_get_property_api(expected, key);
    const got = readable ? __ntsc_json_plain_get_property_api(thrown, key) : undefined;
    if (__ntsc_assert_is_regexp(want) && typeof got === "string" && __ntsc_assert_regexp_test(want, got)) {
      index += 1;
      continue;
    }
    if (!__ntsc_assert_deep(got, want, true, 0)) {
      __ntsc_assert_fail_with(message,
        "Expected values to be strictly deep-equal:\n+ actual - expected\n\n  Comparison {\n+   " + key + ": " + __ntsc_assert_inspect(got, 0) + "\n-   " + key + ": " + __ntsc_assert_inspect(want, 0) + "\n  }\n",
        thrown, expected, operator);
    }
    index += 1;
  }
}

function __ntsc_assert_throws(block: () => unknown, expected?: unknown, message?: string): void {
  let threw = false;
  let thrown: unknown = undefined;
  try {
    block();
  } catch (error) {
    threw = true;
    thrown = error;
  }
  const text = typeof expected === "string" ? expected : message;
  if (!threw) {
    __ntsc_assert_fail_with(undefined, "Missing expected exception" + (text === undefined ? "." : ": " + text), undefined, expected, "throws");
  }
  if (typeof expected !== "string") __ntsc_assert_validate(thrown, expected, message, "throws");
}

function __ntsc_assert_doesNotThrow(block: () => unknown, message?: string): void {
  try {
    block();
  } catch (error) {
    __ntsc_assert_fail_with(undefined, "Got unwanted exception" + (message === undefined ? "." : ": " + message), error, undefined, "doesNotThrow");
  }
}

async function __ntsc_assert_rejects(block: unknown, expected?: unknown, message?: string): Promise<void> {
  let threw = false;
  let thrown: unknown = undefined;
  try {
    if (typeof block === "function") await (block as () => Promise<unknown>)();
    else await (block as Promise<unknown>);
  } catch (error) {
    threw = true;
    thrown = error;
  }
  const text = typeof expected === "string" ? expected : message;
  if (!threw) {
    __ntsc_assert_fail_with(undefined, "Missing expected rejection" + (text === undefined ? "." : ": " + text), undefined, expected, "rejects");
  }
  if (typeof expected !== "string") __ntsc_assert_validate(thrown, expected, message, "rejects");
}

async function __ntsc_assert_doesNotReject(block: unknown, message?: string): Promise<void> {
  try {
    if (typeof block === "function") await (block as () => Promise<unknown>)();
    else await (block as Promise<unknown>);
  } catch (error) {
    __ntsc_assert_fail_with(undefined, "Got unwanted rejection" + (message === undefined ? "." : ": " + message), error, undefined, "doesNotReject");
  }
}

export {
  __ntsc_assert_AssertionError as AssertionError,
  __ntsc_assert_deepEqual as deepEqual,
  __ntsc_assert_deepStrictEqual as deepStrictEqual,
  __ntsc_assert_doesNotMatch as doesNotMatch,
  __ntsc_assert_match as match,
  __ntsc_assert_doesNotReject as doesNotReject,
  __ntsc_assert_doesNotThrow as doesNotThrow,
  __ntsc_assert_equal as equal,
  __ntsc_assert_fail as fail,
  __ntsc_assert_ifError as ifError,
  __ntsc_assert_notDeepEqual as notDeepEqual,
  __ntsc_assert_notDeepStrictEqual as notDeepStrictEqual,
  __ntsc_assert_notEqual as notEqual,
  __ntsc_assert_notStrictEqual as notStrictEqual,
  __ntsc_assert_ok as ok,
  __ntsc_assert_rejects as rejects,
  __ntsc_assert_ok as strict,
  __ntsc_assert_strictEqual as strictEqual,
  __ntsc_assert_throws as throws,
};
export default __ntsc_assert_ok;
