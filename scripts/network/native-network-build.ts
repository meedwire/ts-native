/** Build typed network canaries for the requested Darwin architecture. */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { compileToAssembly } from "../../packages/ts-native-compiler/src/index.ts";

export type NativeNetworkArch = "arm64" | "x86_64";

export function buildNativeNetwork(entry: string, output: string, arch: NativeNetworkArch = "arm64"): void {
  const result = compileToAssembly({ entry: resolve(entry), arch, platform: "darwin", format: "macho" });
  if (!result.success) throw new Error(result.diagnostics.map((diagnostic) => diagnostic.formatted).join("\n"));
  if (result.nativeRuntimeSources && result.nativeRuntimeSources.length > 0) {
    throw new Error("Native network acceptance requires assembly-only runtime sources");
  }
  const executable = resolve(output);
  mkdirSync(dirname(executable), { recursive: true });
  const assembly = executable + ".s";
  writeFileSync(assembly, result.assembly);
  const linked = spawnSync("clang", ["-arch", arch, "-nostdlib", "-lSystem", assembly, "-o", executable], {
    encoding: "utf8", timeout: 60000, maxBuffer: 1048576,
  });
  if (linked.status !== 0) throw new Error(linked.error?.message ?? linked.stderr);
}

export function runNativeNetwork(output: string, marker: string, arch: NativeNetworkArch = "arm64", timeoutMs: number = 30000): string {
  const run = spawnSync("arch", [`-${arch}`, resolve(output)], {
    encoding: "utf8", timeout: timeoutMs, maxBuffer: 1048576,
  });
  if (run.status !== 0 || run.stderr.length > 0 || run.stdout.includes("[runtime]") || !run.stdout.includes(marker)) {
    throw new Error(run.error?.message ?? `${run.signal ?? run.status}: ${run.stdout}${run.stderr}`);
  }
  return run.stdout;
}

/** A TS function's assembly label: `__ntsc_fn_<name>`, or the bare `_<name>` when a raw/FFI ABI exports it. */
export function nativeFunctionSymbol(assembly: string, name: string): string {
  for (const symbol of ["__ntsc_fn_" + name, "_" + name]) {
    if (assembly.includes("\n  " + symbol + ":\n")) return symbol;
  }
  throw new Error("NATIVE_FUNCTION_SYMBOL_" + name);
}
