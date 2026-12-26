/** Verify that a statically typed ptr still accepts both native Value representations. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildNativeNetwork, runNativeNetwork, type NativeNetworkArch, nativeFunctionSymbol } from "../network/native-network-build";

function body(assembly: string, symbol: string): string {
  const label = nativeFunctionSymbol(assembly, symbol);
  const start = assembly.indexOf(`  .globl ${label}\n  ${label}:`);
  assert.ok(start >= 0, `TYPED_PTR_SYMBOL_${symbol}`);
  const end = assembly.indexOf("\n  .globl ", start + 10);
  return assembly.slice(start, end < 0 ? assembly.length : end);
}

const directory = resolve("out/network-modules/typed-ptr");
mkdirSync(directory, { recursive: true });
for (const arch of ["arm64", "x86_64"] as NativeNetworkArch[]) {
  const executable = resolve(directory, `typed-ptr-${arch}`);
  buildNativeNetwork("fixtures/checks/native-mem/typed_ptr_dual_representation.ts", executable, arch);
  const assembly = readFileSync(executable + ".s", "utf8");
  for (const symbol of ["storeWord", "loadWord"]) {
    const emitted = body(assembly, symbol);
    assert.match(emitted, /mem_ptr_inspect_/, `TYPED_PTR_HANDLE_BRANCH_${arch}_${symbol}`);
    assert.match(emitted, /mem_ptr_int_/, `TYPED_PTR_TAGGED_BRANCH_${arch}_${symbol}`);
    assert.match(emitted, /_ntsc_value_to_u32_runtime/, `TYPED_PTR_BOXED_NUMBER_FALLBACK_${arch}_${symbol}`);
    // Cost/ABI seam: an FFI handle unwraps slot 0 after kind 8. Only kind 6
    // can reach the numeric helper; a tagged address shifts by three instead.
    assert.match(emitted, arch === "arm64" ? /eor x\d+, x\d+, #8/ : /xorq \$8, %r\w+/,
      `TYPED_PTR_FOREIGN_KIND_${arch}_${symbol}`);
    assert.match(emitted, arch === "arm64" ? /eor x\d+, x\d+, #6/ : /xorq \$6, %r\w+/,
      `TYPED_PTR_NUMBER_KIND_${arch}_${symbol}`);
    assert.match(emitted, arch === "arm64" ? /ldr x\d+, \[x\d+, #32\]/ : /movq 32\(%r\w+\), %r\w+/,
      `TYPED_PTR_FOREIGN_SLOT_${arch}_${symbol}`);
  }
  const result = runNativeNetwork(executable, "TYPED_PTR_DUAL_PASS", arch);
  console.log(`${arch} ${result.trim()}`);
}
