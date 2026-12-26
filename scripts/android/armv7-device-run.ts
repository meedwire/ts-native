/**
 * Compila um .ts para armeabi-v7a, linka um executavel com o clang do NDK
 * e roda direto no terminal POS via adb.
 *
 * Por que no device: macOS/Apple Silicon nao executa AArch32 (nao ha EL0 de 32 bits) e
 * o emulador arm64 tambem nao — o unico executor real e o terminal.
 *
 * O link e HOSPEDADO (crt + bionic normais): o `_start` da libc chama o `main` que o
 * ntsc emite, e com isso malloc/strcmp/memcpy/setjmp vem prontos, igual ao alvo
 * darwin com -lSystem. Exige codigo PIC — executavel Android e PIE por padrao.
 *
 *   bun run scripts/android/armv7-device-run.ts <entry.ts> [--device=<serial>] [--keep]
 *
 * Saida: stdout do programa no device + EXIT=<codigo>.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { join, basename } from "node:path";
import { scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";

const args = process.argv.slice(2);
const entry = args.find((a) => !a.startsWith("--"));
if (!entry) {
  console.error("uso: bun run scripts/android/armv7-device-run.ts <entry.ts> [--device=<serial>] [--keep]");
  process.exit(2);
}
const keep = args.includes("--keep");
const deviceFlag = args.find((a) => a.startsWith("--device="))?.split("=")[1];

function run(cmd: string, argv: string[], opts: { quiet?: boolean } = {}) {
  const r = spawnSync(cmd, argv, { encoding: "utf8" });
  if (!opts.quiet && r.status !== 0) {
    console.error(`[armv7-run] falhou: ${cmd} ${argv.join(" ")}`);
    if (r.stdout) console.error(r.stdout);
    if (r.stderr) console.error(r.stderr);
  }
  return r;
}

// --- toolchain -------------------------------------------------------------
function resolveNdkClang(): string {
  const roots = [
    process.env.ANDROID_NDK_HOME,
    process.env.ANDROID_NDK_ROOT,
    ...(() => {
      const sdk = process.env.ANDROID_SDK_ROOT ?? join(process.env.HOME ?? "", "Library/Android/sdk");
      const ndkDir = join(sdk, "ndk");
      if (!existsSync(ndkDir)) return [];
      // versao mais alta primeiro
      return readdirSync(ndkDir).sort().reverse().map((v) => join(ndkDir, v));
    })(),
  ].filter((v): v is string => !!v);
  for (const root of roots) {
    for (const host of ["darwin-x86_64", "linux-x86_64", "darwin-arm64"]) {
      const clang = join(root, "toolchains/llvm/prebuilt", host, "bin/clang");
      if (existsSync(clang)) return clang;
    }
  }
  console.error("[armv7-run] NDK nao encontrado (defina ANDROID_NDK_HOME)");
  process.exit(1);
}

// --- device ----------------------------------------------------------------
function resolveDevice(): string {
  if (deviceFlag) return deviceFlag;
  if (process.env.ANDROID_SERIAL) return process.env.ANDROID_SERIAL;
  const out = run("adb", ["devices"], { quiet: true }).stdout ?? "";
  const serials = out.split("\n").slice(1)
    .map((l) => l.trim().split(/\s+/))
    .filter((p) => p[1] === "device")
    .map((p) => p[0]!);
  if (serials.length === 0) {
    console.error("[armv7-run] nenhum device adb conectado");
    process.exit(1);
  }
  return serials[0]!;
}

const clang = resolveNdkClang();
const device = resolveDevice();
const work = scratchFolder("ntsc-armv7");
const name = basename(entry).replace(/\.[jt]sx?$/, "");
const asmBase = join(work, name);

// 1) ntsc -> .s
const compiled = run("bun", [
  "run", "cli.ts", "compile", entry,
  "-o", asmBase,
  "--arch=armv7", "--platform=linux", "--format=elf", "--no-link",
]);
if (compiled.status !== 0) {
  console.error(compiled.stdout ?? "");
  console.error(compiled.stderr ?? "");
  process.exit(1);
}

// 2) .s -> executavel ARM32 estatico
const bin = join(work, `${name}.elf`);
const linked = run(clang, [
  "--target=armv7a-linux-androideabi30",
  "-o", bin, `${asmBase}.s`,
  "-lm", // fmod/ceil dos helpers de numero (libm e separada na bionic)
]);
if (linked.status !== 0) process.exit(1);

// 3) push + exec
const remote = `/data/local/tmp/${name}.elf`;
run("adb", ["-s", device, "push", bin, remote], { quiet: true });
run("adb", ["-s", device, "shell", "chmod", "755", remote], { quiet: true });
const exec = run("adb", ["-s", device, "shell", `${remote}; echo EXIT=$?`], { quiet: true });
process.stdout.write(exec.stdout ?? "");
if (exec.stderr) process.stderr.write(exec.stderr);
run("adb", ["-s", device, "shell", "rm", "-f", remote], { quiet: true });

if (keep) console.error(`[armv7-run] artefatos em ${work}`);
else rmSync(work, { recursive: true, force: true });

const exitLine = (exec.stdout ?? "").match(/EXIT=(\d+)/);
process.exit(exitLine ? Number(exitLine[1]) : 1);
