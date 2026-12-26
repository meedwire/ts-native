import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { buildJniExportName } from "./symbols.ts";
import { compileToAssembly } from "../../index.ts";

test("JNI short names escape underscores, nested classes and UTF-16 code units", () => {
  expect(buildJniExportName("dev.ts_native.Outer$Nested", "echo_value")).toBe("Java_dev_ts_1native_Outer_00024Nested_echo_1value");
  expect(buildJniExportName("dev/ts_native/Entry", "méthod")).toBe("Java_dev_ts_1native_Entry_m_000e9thod");
  expect(buildJniExportName("dev.Entry", "👋")).toBe("Java_dev_Entry__0d83d_0dc4b");
});

test("metadata and emitted JNI entry use identical escaped exports", () => {
  const result = compileToAssembly({ entry: resolve(import.meta.dir, "../../../../../fixtures/checks/native-jni/native_jni_symbol_mangling.ts"), arch: "arm64", platform: "android", format: "elf", artifactMode: "shared" });
  expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
  expect(result.assembly).toContain(".globl Java_dev_ts_1native_Outer_00024Nested_echo_1value");
  expect(result.assembly).not.toContain(".globl Java_dev_ts_native");
});

test("explicit JNI environment and references preserve all pointer bits on arm64", () => {
  const entry = resolve(import.meta.dir, "../../../../../fixtures/checks/native-jni/native_jni_env_handle.ts");
  const result = compileToAssembly({ entry, arch: "arm64", platform: "android", format: "elf", artifactMode: "shared" });
  expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
  const wrapper = result.assembly.split("Java_dev_example_Handles_retain:")[1]?.split(/\bret\b/)[0] ?? "";
  expect(wrapper.match(/bl ntsc_alloc_heap\b/g)?.length).toBe(3);
});
