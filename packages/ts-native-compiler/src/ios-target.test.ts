import { dlopen, FFIType } from "bun:ffi";
import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const root = resolve(import.meta.dir, "../../..");
const fixture = "fixtures/checks/targets/ios_shared_abi.ts";

for (const platform of ["ios", "ios-simulator"] as const) {
  test(`${platform} CLI emits linkable ARM64 Mach-O with explicit platform and minimum OS`, () => {
    if (process.platform !== "darwin") return;
    const dir = mkdtempSync(join(tmpdir(), "ntsc-ios-target-"));
    try {
      const output = join(dir, "probe.dylib");
      const compiled = spawnSync("bun", ["run", "cli.ts", "compile", fixture, "--arch=arm64", `--platform=${platform}`, "--artifact=shared", "--ios-deployment-target=16.0", "-o", output], { cwd: root, encoding: "utf8" });
      expect(compiled.status, compiled.stdout + compiled.stderr).toBe(0);
      expect(readFileSync(`${output}.s`, "utf8")).toContain(`.build_version ${platform === "ios" ? "ios" : "iossimulator"}, 16, 0`);
      const metadata = spawnSync("xcrun", ["vtool", "-show-build", output], { encoding: "utf8" });
      expect(metadata.status, metadata.stderr).toBe(0);
      expect(metadata.stdout).toContain(`platform ${platform === "ios" ? "IOS\n" : "IOSSIMULATOR\n"}`);
      expect(metadata.stdout).toContain("minos 16.0");
      const symbols = spawnSync("nm", ["-g", output], { encoding: "utf8" });
      expect(symbols.status, symbols.stderr).toBe(0);
      expect(symbols.stdout).toMatch(/T _ntsc_ios_probe/);
      expect(symbols.stdout).toMatch(/T _ntsc_gc_collect/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120000);
}

test("iOS rejects unsupported architecture, executable mode and malformed deployment target before compilation", () => {
  for (const invalid of ["--arch=x86_64", "--artifact=executable", "--ios-deployment-target=oops"]) {
    const args = ["run", "cli.ts", "compile", fixture, "--platform=ios", "--arch=arm64", "--artifact=shared"];
    const prefix = invalid.split("=")[0] + "=";
    const compiled = spawnSync("bun", [...args.filter((arg) => !arg.startsWith(prefix)), invalid], { cwd: root, encoding: "utf8" });
    expect(compiled.status).toBe(1);
    expect(compiled.stderr).toContain("iOS requires");
  }
});


test("a program of iOS is the library, linked with its main as the entry and without what nothing reaches", () => {
  if (process.platform !== "darwin") return;
  const dir = mkdtempSync(join(tmpdir(), "ntsc-ios-program-"));
  try {
    const ntsc = (...args: string[]): void => {
      const ran = spawnSync("bun", ["run", "cli.ts", ...args, "--arch=arm64", "--platform=ios-simulator"], { cwd: root, encoding: "utf8" });
      expect(ran.status, ran.stdout + ran.stderr).toBe(0);
    };
    ntsc("compile", fixture, "--artifact=shared", "--no-link", "-o", join(dir, "app"));
    ntsc("link", join(dir, "app.s"), "--artifact=executable", "-o", join(dir, "app"));
    expect(spawnSync("file", [join(dir, "app")], { encoding: "utf8" }).stdout).toContain("Mach-O 64-bit executable arm64");
    expect(spawnSync("xcrun", ["vtool", "-show-build", join(dir, "app")], { encoding: "utf8" }).stdout).toContain("platform IOSSIMULATOR\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 120000);

test("Apple C ABI boxes i32 inputs and preserves mixed floating scalars at runtime", () => {
  if (process.platform !== "darwin") return;
  const dir = mkdtempSync(join(tmpdir(), "ntsc-apple-abi-"));
  try {
    const output = join(dir, "probe.dylib");
    const compiled = spawnSync("bun", ["run", "cli.ts", "compile", fixture, "--arch=arm64", "--platform=darwin", "--artifact=shared", "-o", output], { cwd: root, encoding: "utf8" });
    expect(compiled.status, compiled.stdout + compiled.stderr).toBe(0);
    const library = dlopen(output, {
      main: { args: [], returns: FFIType.i32 },
      ntsc_ios_probe: { args: [FFIType.i32], returns: FFIType.i32 },
      ntsc_ios_mixed: { args: [FFIType.i32, FFIType.f64], returns: FFIType.f64 },
      ntsc_ios_float: { args: [FFIType.f32], returns: FFIType.f32 },
    });
    try {
      library.symbols.main();
      expect(library.symbols.ntsc_ios_probe(35)).toBe(42);
      expect(library.symbols.ntsc_ios_probe(-42)).toBe(-35);
      expect(library.symbols.ntsc_ios_mixed(35, 0.25)).toBe(35.25);
      expect(library.symbols.ntsc_ios_mixed(-42, -0.25)).toBe(-42.25);
      expect(library.symbols.ntsc_ios_float(-1.25)).toBe(-0.75);
    } finally { library.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 120000);

const simulator = process.env.NTSC_IOS_SIMULATOR_UDID;
test.skipIf(!simulator)("iOS simulator executes the generated library through a real C host", () => {
  const dir = mkdtempSync(join(tmpdir(), "ntsc-ios-runtime-"));
  try {
    const output = join(dir, "probe.dylib");
    const compiled = spawnSync("bun", ["run", "cli.ts", "compile", fixture, "--arch=arm64", "--platform=ios-simulator", "--artifact=shared", "-o", output], { cwd: root, encoding: "utf8" });
    expect(compiled.status, compiled.stdout + compiled.stderr).toBe(0);
    const sdk = spawnSync("xcrun", ["--sdk", "iphonesimulator", "--show-sdk-path"], { encoding: "utf8" });
    expect(sdk.status, sdk.stderr).toBe(0);
    const host = join(dir, "host");
    const linked = spawnSync("xcrun", ["--sdk", "iphonesimulator", "clang", "-target", "arm64-apple-ios15.1-simulator", "-isysroot", sdk.stdout.trim(), "fixtures/checks/targets/ios_shared_host.c", "-o", host], { cwd: root, encoding: "utf8" });
    expect(linked.status, linked.stderr).toBe(0);
    const executed = spawnSync("xcrun", ["simctl", "spawn", simulator!, host, output], { encoding: "utf8" });
    expect(executed.status, executed.stdout + executed.stderr).toBe(0);
    expect(executed.stdout).toContain("IOS_SIMULATOR_C_ABI_OK");
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 120000);
