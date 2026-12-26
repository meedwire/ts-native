#!/usr/bin/env bun
import { readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";

const root = resolve(import.meta.dir, "../..");
const example = join(root, "fixtures/labs/native-jvm-interop");
const output = scratchFolder("ntsc-jvm-interop");
const kotlin = process.argv.includes("--kotlin");

function run(command: string, args: string[]): string {
  const result = spawnSync(command, args, { cwd: root, encoding: "utf8", timeout: 120_000 });
  if (result.error || result.status !== 0) {
    throw new Error(`${command}: ${result.error ?? result.status}\n${result.stdout}\n${result.stderr}`);
  }
  const text = result.stdout + result.stderr;
  if (/WARNING in native method|WARNING.*JNI|FATAL ERROR in native method/.test(text)) {
    throw new Error(`JNI validation failed:\n${text}`);
  }
  return text;
}

try {
  if (process.platform !== "darwin" && process.platform !== "linux") {
    throw new Error("This host smoke supports macOS/Linux; Android uses the NDK link workflow.");
  }
  const javaBin = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, "bin") : "";
  const library = join(output, process.platform === "darwin" ? "libinterop.dylib" : "libinterop.so");
  run("bun", ["run", "cli.ts", "compile", join(example, "native.ts"), "-o", library,
    "--artifact=shared", `--platform=${process.platform === "darwin" ? "darwin" : "linux"}`, "--no-link"]);
  const manifest = JSON.parse(readFileSync(`${library}.link.json`, "utf8")) as {
    nativeRuntimeSources: string[];
    linkRequirements: string[];
    linkPthread?: boolean;
  };
  if (manifest.nativeRuntimeSources.some((source) => /\.(cpp|cc|cxx|mm)$/i.test(source))) {
    throw new Error("Unexpected C++ runtime source in direct JNI library");
  }
  run("clang", ["-shared", "-O2", `${library}.s`, ...manifest.nativeRuntimeSources,
    ...manifest.linkRequirements, ...(manifest.linkPthread ? ["-lpthread"] : []), "-o", library]);
  const dependencies = process.platform === "darwin"
    ? run("otool", ["-L", library]) : run("ldd", [library]);
  if (/libc\+\+|libstdc\+\+|libjsi|libhermes|libfbjni/i.test(dependencies)) {
    throw new Error(`Unexpected C++/JSI dependency:\n${dependencies}`);
  }
  const symbols = run("nm", ["-g", library]);
  for (const method of ["initialize", "add", "greet", "invert", "roundTrip"]) {
    if (!symbols.includes(`Java_interop_NativeMath_${method}`)) throw new Error(`Missing JNI export: ${method}`);
  }
  run(join(javaBin, "javac"), ["-d", output, join(example, "NativeMath.java")]);
  const result = run(join(javaBin, "java"), ["-Xcheck:jni", "-cp", output, "interop.NativeMath", library,
    ...(process.argv.includes("--probe-boolean") ? ["--probe-boolean"] : [])]);
  if (!result.includes("NATIVE_JVM_INTEROP_OK")) throw new Error(result);
  console.log("NATIVE_JVM_INTEROP_OK (real JVM, -Xcheck:jni, no C++/JSI dependency)");
  if (kotlin) {
    const jar = join(output, "kotlin-smoke.jar");
    run(process.env.KOTLINC ?? "kotlinc", [join(example, "KotlinSmoke.kt"), "-include-runtime", "-d", jar]);
    const result = run(join(javaBin, "java"), ["-Xcheck:jni", "-cp", jar, "interop.KotlinSmokeKt", library]);
    if (!result.includes("NATIVE_KOTLIN_INTEROP_OK")) throw new Error(result);
    console.log("NATIVE_KOTLIN_INTEROP_OK");
  }
} finally {
  rmSync(output, { recursive: true, force: true });
}
