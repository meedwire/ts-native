import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compileToAssembly } from "../index.ts";

const canaries: { entry: string; marker: string; stdout?: string }[] = [
  { entry: "fixtures/checks/classes/class_member_call_chain.ts", marker: "CLASS_MEMBER_CALL_CHAIN_PASS" },
  { entry: "fixtures/checks/language/number_math_floor.ts", marker: "NUMBER_MATH_FLOOR_PASS" },
  { entry: "fixtures/checks/language/number_signed_zero_output.ts", marker: "NUMBER_SIGNED_ZERO_OUTPUT_PASS", stdout: "-0\n0\nDIRECT:0\n-0\nHIDDEN:0\nleft:0 0:right\n0\nNUMBER_SIGNED_ZERO_OUTPUT_PASS" },
  { entry: "fixtures/checks/native-http/http_bytes_text.ts", marker: "HTTP_BYTES_TEXT_PASS" },
  { entry: "fixtures/checks/classes/class_array_nested_initializers.ts", marker: "CLASS_ARRAY_NESTED_INITIALIZERS_PASS" },
  { entry: "fixtures/checks/module-scope/toplevel_collision_imported_private.ts", marker: "TOPLEVEL_IMPORTED_PRIVATE_COLLISION_PASS" },
  { entry: "fixtures/checks/module-scope/toplevel_collision_exported_homonyms.ts", marker: "TOPLEVEL_EXPORTED_HOMONYMS_PASS" },
  { entry: "fixtures/checks/language/number_math_min_max.ts", marker: "NUMBER_MATH_MIN_MAX_PASS" },
  { entry: "fixtures/checks/language/number_zero_literal_narrowing.ts", marker: "NUMBER_ZERO_LITERAL_NARROWING_PASS" },
  { entry: "fixtures/checks/language/switch_strict_equality.ts", marker: "SWITCH_STRICT_EQUALITY_PASS" },
  { entry: "fixtures/checks/language/logical_operand_values.ts", marker: "LOGICAL_OPERAND_VALUES_PASS" },
  { entry: "fixtures/checks/language/error_dynamic_message.ts", marker: "ERROR_DYNAMIC_MESSAGE_PASS" },
  { entry: "fixtures/checks/classes/derived_constructor_arguments.ts", marker: "DERIVED_CONSTRUCTOR_ARGUMENTS_PASS" },
  { entry: "fixtures/checks/language/string_concat_operands.ts", marker: "STRING_CONCAT_OPERANDS_PASS" },
  { entry: "fixtures/checks/language/throw_through_function_try.ts", marker: "THROW_THROUGH_FUNCTION_TRY_PASS" },
  { entry: "fixtures/checks/native-crypto/kernels.ts", marker: "NATIVE_CRYPTO_KERNELS_PASS" },
  { entry: "fixtures/checks/classes/class_super_method_calls.ts", marker: "CLASS_SUPER_METHOD_CALLS_PASS" },
  { entry: "fixtures/checks/strings/concat_value_coercion.ts", marker: "CONCAT_VALUE_COERCION_PASS" },
];

for (const arch of ["arm64", "x86_64"] as const) {
  for (const canary of canaries) {
    test.skipIf(process.platform !== "darwin")(`${arch}: ${canary.marker} remains correct at O2`, () => {
      const directory = mkdtempSync(join(tmpdir(), "ntsc-codegen-seam-"));
      try {
        const result = compileToAssembly({ entry: resolve(canary.entry), arch, platform: "darwin", format: "macho", optLevel: "O2" });
        expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
        const assembly = join(directory, "seam.s");
        const executable = join(directory, "seam");
        writeFileSync(assembly, result.assembly);
        const linked = spawnSync("clang", ["-arch", arch, "-nostdlib", "-lSystem", assembly, "-o", executable], { encoding: "utf8", timeout: 30000 });
        expect(linked.status, linked.stderr).toBe(0);
        const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 10000 });
        expect(run.status, run.stdout + run.stderr).toBe(0);
        expect(run.stderr).toBe("");
        expect(run.stdout.trim()).toBe(canary.stdout ?? canary.marker);
      } finally { rmSync(directory, { recursive: true, force: true }); }
    }, 120000);
  }
}
