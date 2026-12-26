import { __ntsc_value_strict_eq_native } from "native:ts";

let __ntsc_test_total = 0;
let __ntsc_test_failed = 0;
let __ntsc_test_case_failed = false;
let __ntsc_test_exit_code = 0;
const __ntsc_test_expect_state: { actual: unknown } = { actual: 0 };

function __ntsc_test_expect_toBe(expected: unknown) {
  if (!__ntsc_value_strict_eq_native(__ntsc_test_expect_state.actual, expected)) {
    __ntsc_test_mark_failure(
      "Assertion failed: Expected values to be equal",
    );
  }
}

const __ntsc_test_expect_api = {
  toBe: __ntsc_test_expect_toBe,
};

function __ntsc_test_mark_failure(message: string) {
  if (!__ntsc_test_case_failed) {
    __ntsc_test_case_failed = true;
    __ntsc_test_failed = __ntsc_test_failed + 1;
  }
  __ntsc_runtime_console.log("" + message);
}

function __ntsc_test_describe(name: string, fn: () => void) {
  __ntsc_runtime_console.log("describe " + name);
  fn();
}

function __ntsc_test_it(name: string, fn: () => void) {
  __ntsc_test_total = __ntsc_test_total + 1;
  __ntsc_test_case_failed = false;
  fn();
  if (__ntsc_test_case_failed) {
    __ntsc_runtime_console.log("  x " + name);
  } else {
    __ntsc_runtime_console.log("  v " + name);
  }
}

function __ntsc_test_expect(value: unknown) {
  __ntsc_test_expect_state.actual = value;
  return __ntsc_test_expect_api;
}

function __ntsc_test_finalize() {
  const passed = __ntsc_test_total - __ntsc_test_failed;
  __ntsc_runtime_console.log(
    "test summary total=",
    __ntsc_test_total,
    "passed=",
    passed,
    "failed=",
    __ntsc_test_failed,
  );
  if (__ntsc_test_failed > 0) {
    __ntsc_test_exit_code = 1;
  } else {
    __ntsc_test_exit_code = 0;
  }
}

export function describe(name: string, fn: () => void) {
  __ntsc_test_describe(name, fn);
}

export function it(name: string, fn: () => void) {
  __ntsc_test_it(name, fn);
}

export function expect(value: unknown) {
  return __ntsc_test_expect(value);
}
