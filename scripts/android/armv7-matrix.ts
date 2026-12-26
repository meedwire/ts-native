/**
 * Roda as fixtures `mode=run` da feature-matrix em armeabi-v7a NO TERMINAL POS.
 *
 * Por que um runner separado de check-compiler: aquele executa o binario no host
 * (`runBufferedCommand(outBase, [])`), e nenhum host de desenvolvimento executa
 * AArch32 — nem macOS/Apple Silicon, nem o emulador arm64. O unico executor real e
 * o device. Um `adb shell` por fixture custaria ~250ms x 215; aqui compila e linka
 * local em paralelo, faz UM push do diretorio e roda tudo com um script no device.
 *
 *   bun run scripts/android/armv7-matrix.ts [--device=<serial>] [--only=<id,id>] [--limit=N]
 *                                   [--jobs=N] [--keep] [--report=<arquivo.json>]
 *
 * Gate da fase 4 do porte (documentation/history/armv7-port.md).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";

type Assertions = {
  exitCode?: number;
  stdoutIncludes?: string[];
  stdoutExcludes?: string[];
  stdoutOrdered?: string[];
};
type Entry = {
  id: string;
  status: string;
  mode: string;
  fixture: string;
  assertions?: Assertions;
  optLevel?: string;
};

const argv = process.argv.slice(2);
const flag = (name: string): string | undefined =>
  argv.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=");
const keep = argv.includes("--keep");
const jobs = Number(flag("jobs") ?? "6");
const limit = flag("limit") ? Number(flag("limit")) : undefined;
const only = flag("only")?.split(",").map((s) => s.trim()).filter(Boolean);

function sh(cmd: string, args: string[]) {
  return spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

function resolveNdkClang(): string {
  const roots = [
    process.env.ANDROID_NDK_HOME,
    process.env.ANDROID_NDK_ROOT,
    ...(() => {
      const sdk = process.env.ANDROID_SDK_ROOT ?? join(process.env.HOME ?? "", "Library/Android/sdk");
      const dir = join(sdk, "ndk");
      return existsSync(dir) ? readdirSync(dir).sort().reverse().map((v) => join(dir, v)) : [];
    })(),
  ].filter((v): v is string => !!v);
  for (const root of roots) {
    for (const host of ["darwin-x86_64", "linux-x86_64", "darwin-arm64"]) {
      const clang = join(root, "toolchains/llvm/prebuilt", host, "bin/clang");
      if (existsSync(clang)) return clang;
    }
  }
  console.error("[armv7-matrix] NDK nao encontrado (defina ANDROID_NDK_HOME)");
  process.exit(1);
}

function resolveDevice(): string {
  const explicit = flag("device") ?? process.env.ANDROID_SERIAL;
  if (explicit) return explicit;
  const out = sh("adb", ["devices"]).stdout ?? "";
  const serial = out.split("\n").slice(1)
    .map((l) => l.trim().split(/\s+/))
    .find((p) => p[1] === "device")?.[0];
  if (!serial) {
    console.error("[armv7-matrix] nenhum device adb conectado");
    process.exit(1);
  }
  return serial;
}

const clang = resolveNdkClang();
const device = resolveDevice();

const matrix = JSON.parse(readFileSync("feature-matrix.json", "utf8")) as { features: Entry[] };
let entries = matrix.features.filter((e) => e.status !== "unsupported" && e.mode === "run");
if (only) entries = entries.filter((e) => only.includes(e.id));
if (limit) entries = entries.slice(0, limit);
if (entries.length === 0) {
  console.error("[armv7-matrix] nenhuma entrada selecionada");
  process.exit(1);
}

const work = scratchFolder("ntsc-a7-matrix");
const binDir = join(work, "bin");
mkdirSync(binDir, { recursive: true });

// ---------------------------------------------------------------- build local
type Built = { entry: Entry; name: string; error?: string };
const built: Built[] = [];
let done = 0;

async function buildOne(entry: Entry): Promise<Built> {
  const name = entry.id.replace(/[^a-zA-Z0-9_]/g, "_");
  const asmBase = join(work, name);
  const compileArgs = [
    "run", "cli.ts", "compile", entry.fixture,
    "-o", asmBase,
    "--arch=armv7", "--platform=linux", "--format=elf", "--no-link",
  ];
  if (entry.optLevel === "O1") compileArgs.push("-O1");
  if (entry.optLevel === "O2") compileArgs.push("-O2");
  const c = sh("bun", compileArgs);
  if (c.status !== 0) {
    return { entry, name, error: `compile: ${(c.stdout ?? c.stderr ?? "").split("\n")[0]}` };
  }
  const l = sh(clang, [
    "--target=armv7a-linux-androideabi30",
    "-o", join(binDir, name), `${asmBase}.s`,
    "-lm",
  ]);
  rmSync(`${asmBase}.s`, { force: true });
  if (l.status !== 0) {
    return { entry, name, error: `link: ${(l.stderr ?? "").split("\n")[0]}` };
  }
  return { entry, name };
}

const queue = [...entries];
await Promise.all(Array.from({ length: Math.max(1, jobs) }, async () => {
  for (;;) {
    const entry = queue.shift();
    if (!entry) return;
    built.push(await buildOne(entry));
    done++;
    if (done % 20 === 0) process.stderr.write(`[armv7-matrix] build ${done}/${entries.length}\n`);
  }
}));

const runnable = built.filter((b) => !b.error);
const buildFailures = built.filter((b) => b.error);
console.log(`[armv7-matrix] build: ${runnable.length} ok, ${buildFailures.length} falhas`);

// ------------------------------------------------------------- push + execute
const DELIM = "@@NTSC@@";
const remoteDir = "/data/local/tmp/ntsc-a7-matrix";
const script = [
  "#!/system/bin/sh",
  `cd ${remoteDir}/bin`,
  ...runnable.map((b) => [
    `echo "${DELIM}BEGIN ${b.name}"`,
    // timeout (toybox): um fixture que trava (ex.: timers) nao pode levar o resto da
    // matriz junto — sem isso tudo depois dele vira "sem saida do device".
    `timeout 20 ./${b.name} 2>&1`,
    `echo "${DELIM}EXIT $?"`,
  ].join("\n")),
].join("\n") + "\n";
writeFileSync(join(work, "run.sh"), script);

sh("adb", ["-s", device, "shell", "rm", "-rf", remoteDir]);
sh("adb", ["-s", device, "push", work, remoteDir]);
sh("adb", ["-s", device, "shell", `chmod -R 755 ${remoteDir}`]);
const exec = sh("adb", ["-s", device, "shell", `sh ${remoteDir}/run.sh`]);
sh("adb", ["-s", device, "shell", "rm", "-rf", remoteDir]);

// ------------------------------------------------------------------ conferir
const raw = (exec.stdout ?? "").replace(/\r\n/g, "\n");
const outputs = new Map<string, { stdout: string; exit: number }>();
{
  let current: string | null = null;
  let buf: string[] = [];
  for (const line of raw.split("\n")) {
    if (line.startsWith(`${DELIM}BEGIN `)) {
      current = line.slice(`${DELIM}BEGIN `.length).trim();
      buf = [];
    } else if (line.startsWith(`${DELIM}EXIT `) && current) {
      outputs.set(current, { stdout: buf.join("\n"), exit: Number(line.slice(`${DELIM}EXIT `.length).trim()) });
      current = null;
    } else if (current) {
      buf.push(line);
    }
  }
}

function check(entry: Entry, stdout: string, exit: number): string | null {
  const a = entry.assertions ?? {};
  if (a.exitCode !== undefined && exit !== a.exitCode) return `exit ${exit} != ${a.exitCode}`;
  for (const needle of a.stdoutIncludes ?? []) {
    if (!stdout.includes(needle)) return `falta no stdout: ${JSON.stringify(needle)}`;
  }
  for (const needle of a.stdoutExcludes ?? []) {
    if (stdout.includes(needle)) return `stdout contem proibido: ${JSON.stringify(needle)}`;
  }
  let cursor = 0;
  for (const needle of a.stdoutOrdered ?? []) {
    const at = stdout.indexOf(needle, cursor);
    if (at < 0) return `fora de ordem/ausente: ${JSON.stringify(needle)}`;
    cursor = at + needle.length;
  }
  return null;
}

const failures: Array<{ id: string; reason: string }> = [];
for (const b of buildFailures) failures.push({ id: b.entry.id, reason: b.error! });
let passed = 0;
for (const b of runnable) {
  const got = outputs.get(b.name);
  if (!got) {
    failures.push({ id: b.entry.id, reason: "sem saida do device" });
    continue;
  }
  const reason = check(b.entry, got.stdout, got.exit);
  if (reason) failures.push({ id: b.entry.id, reason });
  else passed++;
}

console.log(`\n[armv7-matrix] ${passed}/${entries.length} passaram no device ${device}`);
if (failures.length > 0) {
  console.log(`[armv7-matrix] ${failures.length} falhas:`);
  for (const f of failures.slice(0, 60)) console.log(`  - ${f.id}: ${f.reason}`);
  if (failures.length > 60) console.log(`  ... e mais ${failures.length - 60}`);
}
const reportPath = flag("report");
if (reportPath) {
  writeFileSync(reportPath, JSON.stringify({ device, passed, total: entries.length,
    buildFailures: buildFailures.length, failures }, null, 2));
  console.log(`[armv7-matrix] relatorio completo em ${reportPath}`);
}
if (keep) console.error(`[armv7-matrix] artefatos em ${work}`);
else rmSync(work, { recursive: true, force: true });
process.exit(failures.length === 0 ? 0 : 1);
