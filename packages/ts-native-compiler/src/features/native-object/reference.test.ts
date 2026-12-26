import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "bun:test";

const ROOT = resolve(import.meta.dir, "../../../../..");

test("a library that only keeps the Activity carries the machine of Java", () => {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-reference-"));
  try {
    const entry = join(directory, "main.ts"), out = join(directory, "libmain.so");
    writeFileSync(entry, `import { provideActivity } from "android:host";
import type { ptr } from "native:ffi";
export function given(activity: ptr): void { provideActivity(activity); }`);
    const built = Bun.spawnSync(["bun", "run", "cli.ts", "compile", entry, "-o", out, "--artifact=shared", "--platform=android", "--arch=arm64", "--no-link"], { cwd: ROOT });
    expect(built.stderr.toString() + built.exitCode).toEndWith("0");
    const assembly = readFileSync(`${out}.s`, "utf8");
    for (const name of ["ntsc_jni_env", "ntsc_jni_ready", "JNI_OnLoad"]) expect(assembly).toMatch(new RegExp(`^\\s*${name}:`, "m"));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}, 60000);
