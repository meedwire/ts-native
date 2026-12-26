/**
 * Build typed native programs for Android arm64 (bionic, NDK clang, hosted
 * `main`) and run them on an adb device. The CLI keeps Android to shared
 * libraries for apps; acceptance executables go through the compiler API.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { compileToAssembly } from "../../packages/ts-native-compiler/src/index.ts";
import { registerExportedSymbolPrefix } from "../../packages/ts-native-asm/src/index.ts";

function ndkClang(): string {
  const sdk = process.env.ANDROID_SDK_ROOT ?? join(process.env.HOME ?? "", "Library/Android/sdk");
  const roots = [process.env.ANDROID_NDK_HOME, process.env.ANDROID_NDK_ROOT,
    ...(existsSync(join(sdk, "ndk")) ? readdirSync(join(sdk, "ndk")).sort().reverse().map((v) => join(sdk, "ndk", v)) : [])]
    .filter((v): v is string => !!v);
  for (const root of roots) {
    for (const host of ["darwin-x86_64", "darwin-arm64", "linux-x86_64"]) {
      const clang = join(root, "toolchains/llvm/prebuilt", host, "bin/clang");
      if (existsSync(clang)) return clang;
    }
  }
  throw new Error("ANDROID_NDK_NOT_FOUND");
}

export function androidDevice(): string {
  if (process.env.ANDROID_SERIAL) return process.env.ANDROID_SERIAL;
  const out = spawnSync("adb", ["devices"], { encoding: "utf8" }).stdout ?? "";
  const serial = out.split("\n").slice(1).map((line) => line.trim().split(/\s+/))
    .find((parts) => parts[1] === "device" && !parts[0]!.includes(":") && !parts[0]!.includes("._"));
  if (!serial) throw new Error("ANDROID_DEVICE_NOT_FOUND");
  return serial[0]!;
}

export type AndroidArch = "arm64" | "armv7";

export function buildAndroidExecutable(entry: string, output: string, arch: AndroidArch = "arm64", extraLinkArgs: string[] = []): string {
  const result = compileToAssembly({ entry: resolve(entry), arch, platform: "android", format: "elf" });
  if (!result.success) throw new Error(result.diagnostics.map((d) => d.formatted).join("\n"));
  const executable = resolve(output);
  mkdirSync(dirname(executable), { recursive: true });
  writeFileSync(executable + ".s", result.assembly);
  // ARMv7 links at API 24, the hosts' minSdk (and runs in AArch32 on ARMv8 phones).
  // arm64 links at API 30: heap pointer tagging starts there, and the harness that
  // disables it needs mallopt (API 26+).
  const triple = arch === "arm64" ? "aarch64-linux-android30" : "armv7a-linux-androideabi24";
  // `native:link` requirements declared by the program (library("vulkan"), ...) go after the objects.
  // bionic tags heap pointers in the top byte (Android 11+), which breaks the native:mem invariant that an address fits a
  // tagged integer (KNOWN_ISSUES §71). Apps turn it off in their manifest; an executable does it before any module starts.
  const untag: string[] = arch === "arm64" ? [executable + ".untag.c"] : [];
  for (const file of untag) writeFileSync(file, "#include <malloc.h>\n__attribute__((constructor)) static void untag(void) { mallopt(M_BIONIC_SET_HEAP_TAGGING_LEVEL, M_HEAP_TAGGING_LEVEL_NONE); }\n");
  const linked = spawnSync(ndkClang(), [`--target=${triple}`, "-o", executable, ...untag, executable + ".s", "-lm", ...(result.linkRequirements ?? []), ...extraLinkArgs],
    { encoding: "utf8", timeout: 120000 });
  if (linked.status !== 0) throw new Error(linked.stderr);
  return executable;
}

export function adb(device: string, args: string[], timeoutMs = 60000): { status: number | null; stdout: string; stderr: string } {
  const run = spawnSync("adb", ["-s", device, ...args], { encoding: "utf8", timeout: timeoutMs, maxBuffer: 16777216 });
  return { status: run.status, stdout: run.stdout ?? "", stderr: run.stderr ?? "" };
}

/** Push and run; `env` is prefixed to the remote command. Returns stdout and the exit code. */
export function runOnDevice(device: string, executable: string, env = "", timeoutMs = 120000): { stdout: string; exit: number } {
  const remote = "/data/local/tmp/" + executable.split("/").pop();
  if (adb(device, ["push", executable, remote]).status !== 0) throw new Error("ANDROID_PUSH " + executable);
  adb(device, ["shell", "chmod", "755", remote]);
  const run = adb(device, ["shell", `${env} ${remote}; echo EXIT=$?`], timeoutMs);
  const exit = Number(/EXIT=(\d+)/.exec(run.stdout)?.[1] ?? "-1");
  return { stdout: run.stdout.replace(/\r/g, "").replace(/EXIT=\d+\n?$/, ""), exit };
}
