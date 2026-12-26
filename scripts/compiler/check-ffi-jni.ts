#!/usr/bin/env bun

import { existsSync, readFileSync, rmSync } from "fs";
import { spawnSync } from "child_process";
import { join, resolve } from "path";
import { scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";

const ROOT = resolve(import.meta.dir, "../..");
const FIXTURES_DIR = resolve(ROOT, "fixtures/labs/native-ffi");

const REQUIRED_FILES = [
  "smoke-libc.ts",
  "smoke-jni.ts",
  "host-phase0.h",
  "host-phase0.c",
  "ffi_many_args_i32.ts",
  "ffi_many_args_f32.ts",
  "ffi_many_args_mixed.ts",
  "ffi_ts_string_ref_slot.ts",
  "phase-native-jni.placeholder.ts",
  "phase-branded-scalars.placeholder.ts",
  "phase-auto-arrays.placeholder.ts",
  "phase-layout-var.placeholder.ts",
  "phase-i64.placeholder.ts",
  "phase-f64.placeholder.ts",
  "phase-struct.placeholder.ts",
  "phase-callback.placeholder.ts",
  "ffi-observability-boundary.placeholder.ts",
] as const;

function fail(message: string): never {
  console.error(`[check-ffi-jni] ${message}`);
  process.exit(1);
}

function expectContains(content: string, needle: string, label: string): void {
  if (!content.includes(needle)) {
    fail(`${label}: expected to contain ${JSON.stringify(needle)}`);
  }
}

function compileFixture(relPath: string): string {
  const fixturePath = resolve(FIXTURES_DIR, relPath);
  const tempDir = scratchFolder("ntsc-check-ffi-jni");
  const output = join(tempDir, "out");
  const proc = spawnSync(
    "bun",
    [
      "run",
      "cli.ts",
      "compile",
      fixturePath,
      "-o",
      output,
      "--artifact=shared",
      "--platform=android",
    ],
    {
      cwd: ROOT,
      encoding: "utf8",
    },
  );

  try {
    if ((proc.status ?? -1) !== 0) {
      fail(
        `${relPath}: compile failed\n${proc.stdout ?? ""}${proc.stderr ?? ""}`,
      );
    }
    return readFileSync(`${output}.s`, "utf8");
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

for (const relPath of REQUIRED_FILES) {
  if (!existsSync(resolve(FIXTURES_DIR, relPath))) {
    fail(`missing fixture ${relPath}`);
  }
}

const hostHeader = readFileSync(resolve(FIXTURES_DIR, "host-phase0.h"), "utf8");
expectContains(hostHeader, "int64_t ffi_i64_echo(int64_t value);", "host-phase0.h");
expectContains(hostHeader, "double ffi_f64_echo(double value);", "host-phase0.h");
expectContains(
  hostHeader,
  "ffi_phase0_pair_i32 ffi_struct_pair_i32_identity(ffi_phase0_pair_i32 value);",
  "host-phase0.h",
);
expectContains(hostHeader, "int32_t ffi_sum_i32(const int32_t* values, int32_t length);", "host-phase0.h");
expectContains(hostHeader, "extern int32_t ffi_phase0_global_counter;", "host-phase0.h");
expectContains(
  hostHeader,
  "typedef int32_t (*ffi_phase0_i32_callback)(int32_t value);",
  "host-phase0.h",
);
expectContains(
  hostHeader,
  "int32_t ffi_call_i32_callback(ffi_phase0_i32_callback callback, int32_t value);",
  "host-phase0.h",
);

const hostSource = readFileSync(resolve(FIXTURES_DIR, "host-phase0.c"), "utf8");
expectContains(hostSource, "return value;", "host-phase0.c");
expectContains(hostSource, "int32_t ffi_phase0_global_counter = 7;", "host-phase0.c");
expectContains(hostSource, "int32_t ffi_sum_i32(const int32_t* values, int32_t length) {", "host-phase0.c");
expectContains(hostSource, "return callback ? callback(value) : value;", "host-phase0.c");

const phases = [
  [
    "phase-native-jni.placeholder.ts",
    "native:jni-importable",
    "JNIEnv",
  ],
  [
    "phase-branded-scalars.placeholder.ts",
    "branded-scalars",
    "jlong",
  ],
  [
    "phase-auto-arrays.placeholder.ts",
    "ffi_sum_i32",
    "readonly number[]",
  ],
  [
    "phase-layout-var.placeholder.ts",
    "ffi_phase0_global_counter",
    ".var<T>(...)",
  ],
  ["phase-i64.placeholder.ts", "ffi_i64_echo", "bigint"],
  ["phase-f64.placeholder.ts", "ffi_f64_echo", "number"],
  ["phase-struct.placeholder.ts", "ffi_struct_pair_i32_identity", "ffi_phase0_pair_i32"],
  ["phase-callback.placeholder.ts", "ffi_call_i32_callback", "callback"],
  [
    "ffi-observability-boundary.placeholder.ts",
    "multi-arg f32/string dynamic probes require explicit ABI coverage",
    "unsafeManyFloats",
  ],
] as const;

for (const [relPath, symbol, signatureHint] of phases) {
  const content = readFileSync(resolve(FIXTURES_DIR, relPath), "utf8");
  expectContains(content, 'status: "placeholder"', relPath);
  expectContains(content, symbol, relPath);
  expectContains(content, signatureHint, relPath);
}

const libcAsm = compileFixture("smoke-libc.ts");
expectContains(libcAsm, "__ntsc_ffi_malloc:", "smoke-libc.ts asm");
expectContains(libcAsm, "__ntsc_ffi_free:", "smoke-libc.ts asm");

const jniAsm = compileFixture("smoke-jni.ts");
expectContains(jniAsm, "__ntsc_ffi_FindClass:", "smoke-jni.ts asm");
expectContains(jniAsm, "__ntsc_ffi_NewStringUTF:", "smoke-jni.ts asm");

console.log("[check-ffi-jni] libc smoke: OK");
console.log("[check-ffi-jni] jni smoke: OK");
console.log("[check-ffi-jni] phase placeholders: OK");
console.log("[check-ffi-jni] future gates inventory: OK");
console.log("CHECK_FFI_JNI_OK");
