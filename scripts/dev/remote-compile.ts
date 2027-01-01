#!/usr/bin/env bun
/**
 * Compila num worker remoto ocioso e liga no Mac. Mesma linha de comando de `cli.ts compile`:
 *
 *   bun run scripts/dev/remote-compile.ts [compile] <entrada> -o <saida> [flags do cli.ts]
 *
 * Fluxo: escolhe um worker livre (trava por worker, sempre liberada) -> sincroniza a arvore de forma
 * incremental (o manifesto de hash mora no worker, ao lado da arvore: varios worktrees usam o mesmo aparelho) -> `cli.ts compile --no-link` la, com teto
 * de tempo -> traz o `.s` comprimido + `.link.json` -> `cli.ts link` aqui (o MESMO codigo de montagem/link).
 * App de janela para macOS, iOS e Android so compila no Mac (SDK da Apple, NDK): o worker recusa e o proximo da lista assume.
 * Erros de compilacao saem iguais aos locais (stderr com os caminhos do worker trocados pelos locais) e com o
 * mesmo codigo de saida. Se o worker cair, tenta o proximo; o ultimo e o Mac local sob `.cache/coord/cpu-lock.sh`.
 *
 * Configuracao (variaveis de ambiente ou flags `--remote-*`, que NAO vao para o cli.ts):
 *   NTSC_REMOTE_WORKERS=phone1,phone2,mi9t,win,local   ordem de escolha (`--remote-workers=`)
 *   NTSC_REMOTE_LINK_LOCK=1                       liga no Mac sob .cache/coord/cpu-lock.sh (padrao: fora da trava; o numero de processos do
 *                                                 assembler ja se adapta a carga da maquina)
 *   NTSC_REMOTE_TIMEOUT=600                       teto de tempo da compilacao remota, em segundos
 *   NTSC_REMOTE_WAIT=60                           quanto esperar um worker liberar antes de cair no Mac local
 *   NTSC_REMOTE_VERBOSE=1 (`--remote-verbose`)    uma linha de tempos por fase em stderr
 *   NTSC_REMOTE_STATS=<arquivo>                   acrescenta o JSON dos tempos (um por linha)
 *   NTSC_REMOTE_RESYNC=1 (`--remote-resync`)      ignora o manifesto e reenvia a arvore toda
 *   --remote-treehash                              so imprime o hash da arvore (pacotes + cli.ts + pasta da entrada) e sai
 *   NTSC_REMOTE_KEEP_ASM_ONLY=1                   so traz o .s/.link.json (nao liga; usado na prova de equivalencia)
 * Prova: `.s` byte a byte igual ao do Mac nas entradas testadas (ver o relatorio da tarefa); `NTSC_REMOTE_KEEP_ASM_ONLY=1` +
 * `--remote-treehash` repetem a prova para uma entrada qualquer. Um worker so entra em uso enquanto essa prova se mantiver.
 * Variaveis NTSC_* (menos NTSC_REMOTE_* e NTSC_CPU_LOCK_*) e BUN_JSC_* vao para o compilador remoto.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync, writeFileSync, appendFileSync, renameSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const STATE = join(ROOT, ".cache/remote");

type WorkerOs = "posix" | "win";
interface Worker {
  id: string;
  kind: "ssh" | "local";
  host?: string;
  os?: WorkerOs;
  /** Raiz da arvore sincronizada no worker. */
  root?: string;
  /** Pasta das saidas por job. */
  outRoot?: string;
  /** Trava do worker (`mkdir` atomico; solta com `rmdir`). */
  lock?: string;
  /** Onde copiar `node_modules` na primeira vez (so posix). */
  seed?: string;
  /** O Bun do worker, quando nao e o do PATH. */
  bun?: string;
}

const WORKERS: Record<string, Worker> = {
  phone1: { id: "phone1", kind: "ssh", host: "taoyao", os: "posix", root: "/root/ntsc-rc1", outRoot: "/root/ntsc-rc1/.rc-out", lock: "/tmp/ntsc.lock1", seed: "/root/ntsc" },
  phone2: { id: "phone2", kind: "ssh", host: "taoyao", os: "posix", root: "/root/ntsc-rc2", outRoot: "/root/ntsc-rc2/.rc-out", lock: "/tmp/ntsc.lock2", seed: "/root/ntsc" },
  mi9t: { id: "mi9t", kind: "ssh", host: "mi9t-ntsc", os: "posix", root: "/opt/ntsc/rc1", outRoot: "/opt/ntsc/rc1/.rc-out", lock: "/tmp/ntsc.lock1", seed: "/opt/ntsc/seed", bun: "/opt/ntsc/bin/bun" },
  win: { id: "win", kind: "ssh", host: "win", os: "win", root: "C:\\rnw088\\ntsc", outRoot: "C:\\rnw088\\ntsc-out", lock: "C:\\rnw088\\ntsc-out\\rc.lock" },
  local: { id: "local", kind: "local" },
};

// ---------------------------------------------------------------- argumentos

interface Options {
  workers: string[];
  timeoutS: number;
  waitS: number;
  verbose: boolean;
  resync: boolean;
  asmOnly: boolean;
  statsFile: string;
  treeHashOnly: boolean;
}

function parseOptions(raw: string[]): { cliArgs: string[]; options: Options } {
  const cliArgs: string[] = [];
  const flag = (name: string): string | undefined => raw.find((a) => a.startsWith(`--remote-${name}=`))?.split("=").slice(1).join("=");
  for (const a of raw) if (!a.startsWith("--remote-")) cliArgs.push(a);
  const workersText = flag("workers") ?? process.env.NTSC_REMOTE_WORKERS ?? "phone1,phone2,local";
  return {
    cliArgs,
    options: {
      workers: workersText.split(",").map((s) => s.trim()).filter((s) => s.length > 0),
      timeoutS: Number(flag("timeout") ?? process.env.NTSC_REMOTE_TIMEOUT ?? 600),
      waitS: Number(flag("wait") ?? process.env.NTSC_REMOTE_WAIT ?? 60),
      verbose: raw.includes("--remote-verbose") || process.env.NTSC_REMOTE_VERBOSE === "1",
      resync: raw.includes("--remote-resync") || process.env.NTSC_REMOTE_RESYNC === "1",
      asmOnly: process.env.NTSC_REMOTE_KEEP_ASM_ONLY === "1",
      statsFile: process.env.NTSC_REMOTE_STATS ?? "",
      treeHashOnly: raw.includes("--remote-treehash"),
    },
  };
}

const parsed = parseOptions(process.argv.slice(2));
const options = parsed.options;
let cliArgs = parsed.cliArgs;
if (cliArgs[0] === "compile") cliArgs = cliArgs.slice(1);
const entryArg = cliArgs.find((a, i) => !a.startsWith("-") && cliArgs[i - 1] !== "-o");
if (!entryArg) {
  console.error("Usage: remote-compile.ts [compile] <entry.ts> [-o output] [flags do cli.ts compile] [--remote-workers=a,b] [--remote-verbose]");
  process.exit(1);
}
const entry = resolve(process.cwd(), entryArg);
const outIdx = cliArgs.indexOf("-o");
const outArg = outIdx >= 0 ? cliArgs[outIdx + 1] : undefined;
const hasOutput = typeof outArg === "string" && outArg !== "" && !outArg.startsWith("-");
const output = hasOutput ? resolve(process.cwd(), outArg!) : join(dirname(entry), "dist", basename(entry, extname(entry)) || "main");
const asmPath = output.endsWith(".s") ? output : `${output}.s`;
const binPath = output.endsWith(".s") ? output.replace(/\.s$/, "") : output;
const linkJsonPath = `${asmPath.replace(/\.s$/, "")}.link.json`;
const noLink = cliArgs.includes("--no-link");

/** Flags para o compilador remoto: alvo e arquitetura EXPLICITOS (o default do cli.ts depende do host). */
function targetFlags(): string[] {
  const out: string[] = [];
  const hasPlatform = cliArgs.some((a, i) => a.startsWith("--platform=") || a === "--platform" && cliArgs[i + 1] !== undefined);
  if (!hasPlatform) out.push(`--platform=${process.platform === "win32" ? "windows" : process.platform}`);
  if (!cliArgs.some((a) => a.startsWith("--arch="))) out.push(`--arch=${process.arch === "arm64" ? "arm64" : "x86_64"}`);
  return out;
}
/** Os argumentos do cli.ts sem `-o <x>`, sem `--no-link` e sem a entrada (essa vira caminho remoto). */
function passthroughFlags(): string[] {
  const out: string[] = [];
  for (let i = 0; i < cliArgs.length; i += 1) {
    const a = cliArgs[i]!;
    if (a === "-o") { i += 1; continue; }
    if (a === "--no-link") continue;
    if (!a.startsWith("-") && cliArgs[i - 1] !== "--platform") continue;
    out.push(a);
  }
  return out;
}

// ---------------------------------------------------------------- utilidades

const t0 = performance.now();
const phases: Record<string, number> = {};
async function timed<T>(name: string, fn: () => Promise<T> | T): Promise<T> {
  const start = performance.now();
  try { return await fn(); } finally { phases[name] = (phases[name] ?? 0) + (performance.now() - start) / 1000; }
}
function log(msg: string): void { if (options.verbose) console.error(`[remote] ${msg}`); }

const SSH_BASE = ["ssh", "-q", "-o", "BatchMode=yes", "-o", "ConnectTimeout=8", "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=4"];

interface SshResult { code: number; stdout: string }
async function ssh(host: string, command: string, opts: { stdin?: string; stdoutFile?: string; timeoutMs?: number; capture?: boolean } = {}): Promise<SshResult> {
  const proc = Bun.spawn([...SSH_BASE, host, command], {
    stdin: opts.stdin ? Bun.file(opts.stdin) : "ignore",
    stdout: opts.stdoutFile ? Bun.file(opts.stdoutFile) : "pipe",
    stderr: "pipe",
  });
  let timedOut = false;
  const timer = opts.timeoutMs ? setTimeout(() => { timedOut = true; proc.kill("SIGKILL"); }, opts.timeoutMs) : undefined;
  const errDone = relayStderr(proc.stderr as ReadableStream<Uint8Array>, opts.capture === true ? (currentRewrite ?? ((s) => s)) : undefined);
  const stdout = opts.stdoutFile ? "" : await new Response(proc.stdout as ReadableStream<Uint8Array>).text();
  const code = await proc.exited;
  await errDone;
  if (timer) clearTimeout(timer);
  return { code: timedOut ? 124 : code, stdout };
}

let currentRewrite: ((line: string) => string) | undefined;
let stderrSeen = "";
/** stderr do compilador remoto, guardado (com os caminhos do worker trocados pelos locais) ate o resultado ser final. */
async function relayStderr(stream: ReadableStream<Uint8Array>, rewrite?: (line: string) => string): Promise<void> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  const flushLine = (line: string): void => {
    if (rewrite) stderrSeen += `${rewrite(line)}\n`;
    else if (options.verbose && line.trim() !== "") console.error(`[remote] ssh: ${line}`);
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    pending += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = pending.indexOf("\n")) >= 0) {
      flushLine(pending.slice(0, nl).replace(/\r$/, ""));
      pending = pending.slice(nl + 1);
    }
  }
  if (pending.length > 0) flushLine(pending);
}
function emitStderr(): void {
  if (stderrSeen) process.stderr.write(stderrSeen);
  stderrSeen = "";
}

function localRun(cmd: string[], opts: { stdoutFile?: string; stdin?: string } = {}): number {
  const r = Bun.spawnSync(cmd, { cwd: ROOT, stdout: opts.stdoutFile ? Bun.file(opts.stdoutFile) : "inherit", stderr: "inherit", stdin: opts.stdin ? Bun.file(opts.stdin) : "ignore" });
  return r.exitCode ?? 1;
}

const shq = (s: string): string => `'${s.replaceAll("'", "'\\''")}'`;
const jobId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const stage = join(STATE, "jobs", jobId);
const stageRel = `.cache/remote/jobs/${jobId}`;
mkdirSync(stage, { recursive: true });
// O que um processo interrompido deixou: nenhum trabalho dura um dia.
for (const name of readdirSync(join(STATE, "jobs"))) {
  const left = statSync(join(STATE, "jobs", name), { throwIfNoEntry: false });
  if (left !== undefined && Date.now() - left.mtimeMs > 86_400_000) rmSync(join(STATE, "jobs", name), { recursive: true, force: true });
}

// ---------------------------------------------------------------- indice local e sync

const SYNC_FILES = ["cli.ts", "feature-matrix.json", "package.json", "tsconfig.json", "bun.lock"];
const SYNC_DIRS = ["packages", "scripts", "examples", "fixtures"];
const SKIP_DIRS = new Set(["node_modules", ".git", "out", "dist", "build", ".cache", "artifacts", "run-macos", ".gradle", ".cxx", "coverage", "DerivedData", "Pods", ".build", ".next"]);
const SKIP_EXT = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".icns", ".mp4", ".mov", ".mp3", ".wav", ".dylib", ".so", ".o", ".a", ".apk", ".aab", ".aar", ".jar", ".flat", ".zip", ".tgz", ".gz", ".pcm", ".class", ".dex", ".bin", ".keystream", ".msgpack", ".hmap"]);
const MAX_FILE = 2 * 1024 * 1024;

interface IndexEntry { size: number; mtimeMs: number; hash: string }
type FileIndex = Map<string, IndexEntry>;

function walk(dirAbs: string, relBase: string, found: string[], limits?: { files: number; bytes: number }): void {
  for (const name of readdirSync(dirAbs)) {
    const abs = join(dirAbs, name);
    let st;
    try { st = statSync(abs); } catch { continue; }
    if (st.isDirectory()) {
      if (SKIP_DIRS.has(name)) continue;
      walk(abs, `${relBase}/${name}`, found, limits);
    } else if (st.isFile()) {
      if (SKIP_EXT.has(extname(name).toLowerCase()) || st.size > MAX_FILE) continue;
      if (name === ".DS_Store" || name.startsWith("._")) continue;
      found.push(`${relBase}/${name}`);
      if (limits) {
        limits.files -= 1;
        limits.bytes -= st.size;
        if (limits.files < 0 || limits.bytes < 0) throw new Error("diretorio da entrada grande demais para sincronizar");
      }
    }
  }
}

function sha1(abs: string): string {
  return createHash("sha1").update(readFileSync(abs)).digest("hex");
}

/** Arquivos do repositorio que o compile pode ler, com hash (cache por tamanho+mtime em .cache/remote/hash-cache.json). */
function buildIndex(): FileIndex {
  mkdirSync(STATE, { recursive: true });
  const cachePath = join(STATE, "hash-cache.json");
  let cache: Record<string, IndexEntry> = {};
  try { cache = JSON.parse(readFileSync(cachePath, "utf8")); } catch { cache = {}; }
  const rels: string[] = SYNC_FILES.filter((f) => existsSync(join(ROOT, f)));
  for (const d of SYNC_DIRS) if (existsSync(join(ROOT, d))) walk(join(ROOT, d), d, rels);
  const index: FileIndex = new Map();
  const next: Record<string, IndexEntry> = {};
  for (const rel of rels) {
    const abs = join(ROOT, rel);
    const st = statSync(abs);
    const cached = cache[rel];
    const info: IndexEntry = cached && cached.size === st.size && cached.mtimeMs === st.mtimeMs ? cached : { size: st.size, mtimeMs: st.mtimeMs, hash: sha1(abs) };
    next[rel] = info;
    index.set(rel, info);
  }
  writeFileSync(cachePath, JSON.stringify(next));
  return index;
}

/** Hash do que decide o .s: o compilador/pacotes, cli.ts e a pasta da entrada (para provar que a arvore nao mudou entre duas compilacoes). */
function treeHash(index: FileIndex, entryRel: string): string {
  const h = createHash("sha1");
  const entryDir = dirname(entryRel);
  for (const rel of [...index.keys()].sort()) {
    if (rel === "cli.ts" || rel === "feature-matrix.json" || rel.startsWith("packages/") || (entryDir !== "." && rel.startsWith(`${entryDir}/`))) h.update(`${rel}:${index.get(rel)!.hash}\n`);
  }
  return h.digest("hex").slice(0, 12);
}

/** Entrada fora da arvore sincronizada: os arquivos da pasta dela vao junto, so neste job (links em jobs/<id>/tree/ext). */
function mapEntry(): { remoteRel: string; extra: { rel: string; abs: string }[]; external: boolean } {
  const rel = relative(ROOT, entry);
  if (!rel.startsWith("..") && !rel.startsWith("/")) {
    const top = rel.split("/")[0]!;
    if (SYNC_DIRS.includes(top) || SYNC_FILES.includes(rel)) return { remoteRel: rel, extra: [], external: false };
  }
  const dir = dirname(entry);
  const list: string[] = [];
  walk(dir, "", list, { files: 400, bytes: 8 * 1024 * 1024 });
  const base = `${stageRel}/tree/ext`;
  return { remoteRel: `${base}/${basename(entry)}`, extra: list.map((r) => ({ rel: `${base}${r}`, abs: join(dir, r.slice(1)) })), external: true };
}

const MANIFEST = ".sync-manifest.json";
/** O que esta na arvore do worker agora. Mora la, sob a trava: cada worktree que usa o aparelho ve o que o anterior deixou. */
async function loadManifest(w: Worker): Promise<Record<string, string> | null> {
  if (options.resync) return null;
  const r = await ssh(hostFor(w), w.os === "win" ? winCmd(`type ${w.root}\\${MANIFEST}`) : `cat ${shq(`${w.root!}/${MANIFEST}`)}`);
  try { return JSON.parse(r.stdout) as Record<string, string>; } catch { return null; }
}
/** Falhou ao gravar: o worker fica sem manifesto e o proximo sync reenvia tudo. */
async function saveManifest(w: Worker, index: FileIndex): Promise<void> {
  const files: Record<string, string> = {};
  for (const [rel, info] of index) files[rel] = info.hash;
  const folder = join(stage, "manifest"), tgz = join(stage, "manifest.tgz");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, MANIFEST), JSON.stringify(files));
  if (Bun.spawnSync(["tar", "--format", "gnutar", "-czf", tgz, "-C", folder, MANIFEST], { env: { ...process.env, COPYFILE_DISABLE: "1" }, stdout: "ignore", stderr: "inherit" }).exitCode !== 0) return;
  await ssh(hostFor(w), w.os === "win" ? winCmd(`tar -xzf - -C ${w.root}`) : `tar -xzf - -C ${shq(w.root!)}`, { stdin: tgz });
}

// ---------------------------------------------------------------- comandos no worker

function envForJob(): [string, string][] {
  return Object.entries(process.env).filter(([k, v]) => v !== undefined && (k.startsWith("BUN_JSC_") || (k.startsWith("NTSC_") && !k.startsWith("NTSC_REMOTE") && !k.startsWith("NTSC_CPU_LOCK") && k !== "NTSC_ASM_JOBS"))).map(([k, v]) => [k, v!]);
}

function remoteJobPaths(w: Worker): { outDir: string; outBase: string; script: string } {
  const sep = w.os === "win" ? "\\" : "/";
  const outDir = w.os === "win" ? `${w.outRoot}\\rc-${jobId}` : `${w.outRoot}/rc-${jobId}`;
  const script = w.os === "win" ? `${w.root}\\.cache\\remote\\jobs\\${jobId}\\job.cmd` : `${w.root}/${stageRel}/job.sh`;
  return { outDir, outBase: `${outDir}${sep}${basename(binPath)}`, script };
}

function jobScript(w: Worker, remoteEntry: string): string {
  const { outDir, outBase } = remoteJobPaths(w);
  const flags = [...passthroughFlags(), ...targetFlags(), "--no-link"];
  const env = envForJob();
  if (w.os === "win") {
    for (const a of [remoteEntry, ...flags, ...env.flat()]) if (/["%&|<>^]/.test(a)) throw new Error(`argumento nao suportado no worker Windows: ${a}`);
    const q = (s: string): string => `"${s}"`;
    return [
      "@echo off",
      `cd /d ${w.root}`,
      `if not exist ${q(outDir)} mkdir ${q(outDir)}`,
      ...env.map(([k, v]) => `set ${k}=${v}`),
      `bun run cli.ts compile ${q(remoteEntry)} -o ${q(outBase)} ${flags.map(q).join(" ")} 1>${q(`${outDir}\\stdout.txt`)}`,
      `echo %errorlevel% > ${q(`${outDir}\\rc.txt`)}`,
      "",
    ].join("\r\n");
  }
  return [
    `cd ${shq(w.root!)} || exit 99`,
    `mkdir -p ${shq(outDir)}`,
    ...env.map(([k, v]) => `export ${k}=${shq(v)}`),
    `timeout -s KILL ${options.timeoutS + 30} ${w.bun ?? "bun"} run cli.ts compile ${shq(remoteEntry)} -o ${shq(outBase)} ${flags.map(shq).join(" ")} >${shq(`${outDir}/stdout.txt`)}`,
    `echo $? > ${shq(`${outDir}/rc.txt`)}`,
    "",
  ].join("\n");
}

const hostFor = (w: Worker): string => w.host!;
const winCmd = (c: string): string => `cmd /c "${c}"`;

async function tryLock(w: Worker): Promise<boolean> {
  const cmd = w.os === "win" ? winCmd(`mkdir ${w.lock} 2>nul && echo LOCKED`) : `mkdir ${shq(w.lock!)} 2>/dev/null && echo LOCKED`;
  const r = await ssh(hostFor(w), cmd);
  if (r.code === 255) throw new Error(`ssh ${w.host} indisponivel`);
  return r.stdout.includes("LOCKED");
}
function unlockSync(w: Worker): void {
  const cmd = w.os === "win" ? winCmd(`rmdir ${w.lock}`) : `rmdir ${shq(w.lock!)} 2>/dev/null`;
  Bun.spawnSync([...SSH_BASE, hostFor(w), cmd], { stdout: "ignore", stderr: "ignore" });
}

/** Mata, no worker, o que este job iniciou (identificado pelo nome da pasta de saida), e apaga a pasta. */
function cleanupSync(w: Worker): void {
  const { outDir } = remoteJobPaths(w);
  const cmd = w.os === "win"
    ? `powershell -NoProfile -Command "$id='${jobId}'; Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'bun.exe' -or $_.Name -eq 'cmd.exe') -and $_.CommandLine -like ('*' + $id + '*') -and $_.CommandLine -notlike '*Get-CimInstance*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; foreach ($i in 1..8) { Remove-Item -Recurse -Force '${outDir}','${w.root}\\.cache\\remote\\jobs\\${jobId}' -ErrorAction SilentlyContinue; if (-not (Test-Path '${outDir}')) { break }; Start-Sleep -Milliseconds 500 }"`
    : `rm -rf ${shq(outDir)} ${shq(`${w.root}/${stageRel}`)}; pkill -9 -f ${shq(`[r]c-${jobId}`)} 2>/dev/null; true`;
  Bun.spawnSync([...SSH_BASE, hostFor(w), cmd], { stdout: "ignore", stderr: "ignore" });
}

async function ensureSetup(w: Worker): Promise<void> {
  // Todo pacote de `packages/` se acha pelo nome a partir da raiz do worker, e também pelos apelidos daqui (`react`). A marca guarda quais: mudou, refaz.
  const links = readdirSync(join(ROOT, "packages"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => ({ name: d.name, folder: d.name }));
  const modules = join(ROOT, "node_modules"), scopes = readdirSync(modules).filter((name) => name.startsWith("@"));
  for (const scope of ["", ...scopes]) {
    for (const d of readdirSync(join(modules, scope), { withFileTypes: true })) {
      const folder = d.isSymbolicLink() ? /^(?:\.\.\/)+packages\/([^/]+)$/.exec(readlinkSync(join(modules, scope, d.name)))?.[1] : undefined;
      if (folder !== undefined && folder !== d.name) links.push({ name: join(scope, d.name), folder });
    }
  }
  // O mesmo TypeScript daqui: outra versão daria outro `.s`.
  const { version } = JSON.parse(readFileSync(join(ROOT, "packages/ts-native-compiler/node_modules/typescript/package.json"), "utf8")) as { version: string };
  const mark = join(STATE, `setup-${w.id}`), wanted = [version, ...links.map((one) => `${one.name} ${one.folder}`)].join("\n");
  if (existsSync(mark) && readFileSync(mark, "utf8") === wanted && !options.resync) return;
  if (w.os === "win") {
    const r = await ssh(hostFor(w), winCmd(`if exist ${w.root}\\node_modules ( (if not exist ${w.outRoot} mkdir ${w.outRoot}) & echo OK )`));
    if (!r.stdout.includes("OK")) throw new Error("worker Windows sem node_modules (rode bun install la)");
  } else {
    // Semeia node_modules (a copia do repositorio ja instalado no worker) e recria os links dos pacotes do workspace.
    const script = [
      `set -e; mkdir -p ${shq(w.root!)}/packages ${shq(w.outRoot!)}`,
      `if [ ! -d ${shq(w.root!)}/node_modules ]; then cp -a ${shq(w.seed!)}/node_modules ${shq(w.root!)}/node_modules; for d in ${shq(w.seed!)}/packages/*/node_modules; do p=$(basename $(dirname $d)); mkdir -p ${shq(w.root!)}/packages/$p; cp -a $d ${shq(w.root!)}/packages/$p/node_modules; done; fi`,
      ...links.map(({ name, folder }) => `mkdir -p "$(dirname ${shq(`${w.root!}/node_modules/${name}`)})"; [ -e ${shq(`${w.root!}/node_modules/${name}`)} ] || ln -sfn ${name.includes("/") ? "../" : ""}../packages/${folder} ${shq(`${w.root!}/node_modules/${name}`)}`),
      `cd ${shq(w.root!)}/node_modules; [ -d .bun/typescript@${version}/node_modules/typescript ]; ln -sfn .bun/typescript@${version}/node_modules/typescript typescript`,
      "echo OK",
    ].join("\n");
    const file = join(stage, "setup.sh");
    writeFileSync(file, script);
    const r = await ssh(hostFor(w), "sh -s", { stdin: file });
    if (!r.stdout.includes("OK")) throw new Error(`setup do worker ${w.id} falhou`);
  }
  mkdirSync(STATE, { recursive: true });
  writeFileSync(mark, wanted);
}

// ---------------------------------------------------------------- execucao em um worker

interface RemoteOutcome { kind: "ok" | "compile-error" | "infra-fail" | "timeout"; rc: number; stdout: string; note?: string }

function makeRewrite(w: Worker): (line: string) => string {
  const remote = w.root!;
  const esc = remote.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const extLocal = dirname(entry);
  if (w.os === "win") {
    const extRe = new RegExp(`C:[\\\\/]+rnw088[\\\\/]+ntsc[\\\\/]+\\.cache[\\\\/]+remote[\\\\/]+jobs[\\\\/]+${jobId}[\\\\/]+tree[\\\\/]+ext((?:[\\\\/][^\\s:)'"]*)?)`, "gi");
    const winRe = new RegExp(`C:[\\\\/]+rnw088[\\\\/]+ntsc((?:[\\\\/][^\\s:)'"]*)?)`, "gi");
    const outRe = new RegExp(`C:[\\\\/]+rnw088[\\\\/]+ntsc-out[\\\\/]+rc-${jobId}`, "gi");
    return (line) => line.replace(extRe, (_m, rest: string) => extLocal + rest.replaceAll("\\", "/")).replace(outRe, dirname(output)).replace(winRe, (_m, rest: string) => ROOT + rest.replaceAll("\\", "/"));
  }
  const extRe = new RegExp(`${esc}/${stageRel.replace(/[.]/g, "\\.")}/tree/ext`, "g");
  const re = new RegExp(`${esc}/\\.rc-out/rc-${jobId}`, "g");
  const reRoot = new RegExp(esc, "g");
  return (line) => line.replace(extRe, extLocal).replace(re, dirname(output)).replace(reRoot, ROOT);
}

async function runOnWorker(w: Worker, mapped: ReturnType<typeof mapEntry>): Promise<RemoteOutcome> {
  const host = hostFor(w);
  currentRewrite = makeRewrite(w);
  const { outDir, script } = remoteJobPaths(w);

  await timed("setup", () => ensureSetup(w));
  // O indice sai DEPOIS da trava (a espera pode durar): o manifesto registra o que existia ao enviar.
  const index = await timed("index", () => buildIndex());
  lastTree = treeHash(index, mapped.external ? "" : mapped.remoteRel);

  // --- sync
  const manifest = await timed("manifest", () => loadManifest(w));
  const changed: string[] = [];
  const removed: string[] = [];
  for (const [rel, info] of index) if (!manifest || manifest[rel] !== info.hash) changed.push(rel);
  if (manifest) for (const rel of Object.keys(manifest)) if (!index.has(rel)) removed.push(rel);
  const scriptFile = w.os === "win" ? "job.cmd" : "job.sh";
  mkdirSync(stage, { recursive: true });
  writeFileSync(join(stage, scriptFile), jobScript(w, mapped.remoteRel));
  const treeRoot = join(stage, "tree");
  for (const { rel, abs } of mapped.extra) {
    const dest = join(ROOT, rel);
    mkdirSync(dirname(dest), { recursive: true });
    rmSync(dest, { force: true });
    Bun.spawnSync(["ln", "-s", abs, dest]);
  }
  void treeRoot;
  const listFile = join(stage, "files.txt");
  const sendList = [...changed, `${stageRel}/${scriptFile}`, ...mapped.extra.map((e) => e.rel)];
  writeFileSync(listFile, sendList.join("\n") + "\n");
  const tgz = join(stage, "sync.tgz");
  const tarArgs = ["tar", "--format", "gnutar", "-h", "-czf", tgz, "-C", ROOT, "-T", listFile];
  const tarEnv = { ...process.env, COPYFILE_DISABLE: "1" };
  const tar = Bun.spawnSync(tarArgs, { env: tarEnv, stdout: "ignore", stderr: "inherit" });
  if (tar.exitCode !== 0) return { kind: "infra-fail", rc: 1, stdout: "", note: "tar local falhou" };
  const syncBytes = statSync(tgz).size;

  // O manifesto sai antes de a arvore mudar e volta inteiro depois: um envio cortado nunca passa por completo.
  const extractCmd = w.os === "win"
    ? winCmd(`(if exist ${w.root}\\${MANIFEST} del /q ${w.root}\\${MANIFEST}) & tar -xzf - -C ${w.root}`)
    : `mkdir -p ${shq(w.root!)} && rm -f ${shq(`${w.root!}/${MANIFEST}`)} && tar -xzf - -C ${shq(w.root!)}`;
  const up = await timed("sync", async () => {
    const r = await ssh(host, extractCmd, { stdin: tgz });
    if (r.code === 0 && removed.length > 0) {
      const rmFile = join(stage, "removed.txt");
      writeFileSync(rmFile, removed.join("\n") + "\n");
      const rmCmd = w.os === "win"
        ? `powershell -NoProfile -Command "foreach ($l in $input) { Remove-Item -Force -LiteralPath (Join-Path '${w.root}' $l.Trim()) -ErrorAction SilentlyContinue }"`
        : `cd ${shq(w.root!)} && xargs rm -f`;
      return ssh(host, rmCmd, { stdin: rmFile });
    }
    return r;
  });
  if (up.code !== 0) return { kind: "infra-fail", rc: up.code, stdout: "", note: "sync falhou" };
  // Arquivo que mudou entre o hash e o tar nao entra no manifesto como enviado: o proximo sync o reenvia.
  for (const rel of changed) {
    try { const st = statSync(join(ROOT, rel)); const info = index.get(rel)!; if (st.size !== info.size || st.mtimeMs !== info.mtimeMs) index.set(rel, { ...info, hash: "stale" }); } catch { index.delete(rel); }
  }
  await timed("manifest", () => saveManifest(w, index));
  phases.syncFiles = changed.length;
  phases.syncKB = Math.round(syncBytes / 1024);

  // --- compile
  const runCmd = w.os === "win" ? winCmd(`${script}`) : `sh ${shq(script)}`;
  stderrSeen = "";
  const compile = await timed("compile", () => ssh(host, runCmd, { timeoutMs: options.timeoutS * 1000, capture: true }));
  if (compile.code === 255) return { kind: "infra-fail", rc: 255, stdout: "", note: "ssh caiu durante a compilacao" };
  if (compile.code === 124) return { kind: "timeout", rc: 124, stdout: "", note: `teto de ${options.timeoutS}s` };

  // --- traz os resultados (tar.gz em fluxo)
  const resultTgz = join(stage, "result.tgz");
  const fetchCmd = w.os === "win"
    ? winCmd(`tar -czf - -C ${outDir} .`)
    : `tar -cf - -C ${shq(outDir)} . | gzip -1`;
  const fetched = await timed("fetch", () => ssh(host, fetchCmd, { stdoutFile: resultTgz }));
  if (fetched.code !== 0) return { kind: "infra-fail", rc: fetched.code, stdout: "", note: "fetch falhou" };
  phases.fetchMB = Math.round(statSync(resultTgz).size / 1024 / 1024 * 10) / 10;
  const dir = join(stage, "result");
  mkdirSync(dir, { recursive: true });
  if (Bun.spawnSync(["tar", "-xzf", resultTgz, "-C", dir], { stdout: "ignore", stderr: "inherit" }).exitCode !== 0) return { kind: "infra-fail", rc: 1, stdout: "", note: "result.tgz invalido" };
  const rcText = existsSync(join(dir, "rc.txt")) ? readFileSync(join(dir, "rc.txt"), "utf8").trim() : "";
  const rc = rcText === "" ? 255 : Number(rcText);
  const stdoutTxt = existsSync(join(dir, "stdout.txt")) ? readFileSync(join(dir, "stdout.txt"), "utf8") : "";
  if (rc === 0) {
    const remoteAsm = join(dir, `${basename(binPath)}.s`);
    const remoteJson = join(dir, `${basename(binPath)}.link.json`);
    if (!existsSync(remoteAsm) || !existsSync(remoteJson)) return { kind: "infra-fail", rc: 1, stdout: stdoutTxt, note: "faltou .s/.link.json" };
    mkdirSync(dirname(asmPath), { recursive: true });
    const normalized = normalizeAsm(w, remoteAsm);
    renameSync(normalized, asmPath);
    const manifestJson = JSON.parse(readFileSync(remoteJson, "utf8"));
    manifestJson.assembly = asmPath;
    manifestJson.nativeRuntimeSources = (manifestJson.nativeRuntimeSources ?? []).map((p: string) => makeRewrite(w)(p));
    writeFileSync(linkJsonPath, JSON.stringify(manifestJson, null, 2) + "\n", "utf8");
    return { kind: "ok", rc: 0, stdout: stdoutTxt };
  }
  if (rc === 1) return { kind: "compile-error", rc, stdout: stdoutTxt };
  return { kind: "infra-fail", rc, stdout: stdoutTxt, note: `compilador remoto saiu com ${rc}` };
}

/** Troca os caminhos do worker embutidos no .s pelos locais (so se existirem; a prova de equivalencia mede). */
function normalizeAsm(w: Worker, file: string): string {
  const needle = w.os === "win" ? "rnw088" : w.root!;
  const data = readFileSync(file);
  if (!data.includes(needle)) return file;
  const text = data.toString("utf8");
  const fixed = w.os === "win"
    ? text.replace(/C:[\\/]+rnw088[\\/]+ntsc(?:-out[\\/]+rc-[a-z0-9]+)?([\\/][^\s"',:)]*)?/gi, (_m, rest: string | undefined) => ROOT + (rest ?? "").replaceAll("\\", "/"))
    : text.split(`${w.root}/.rc-out/rc-${jobId}`).join(dirname(output)).split(w.root!).join(ROOT);
  const out = `${file}.norm`;
  writeFileSync(out, fixed);
  return out;
}

// ---------------------------------------------------------------- local (fallback)

function runLocal(): number {
  log("local (sob a trava de CPU)");
  const lock = join(ROOT, ".cache/coord/cpu-lock.sh");
  const cmd = existsSync(lock)
    ? ["zsh", lock, "remoto", "--", "bun", "run", "cli.ts", "compile", entry, "-o", output, ...passthroughFlags(), ...cliArgs.filter((a) => a === "--no-link")]
    : ["bun", "run", "cli.ts", "compile", entry, "-o", output, ...passthroughFlags(), ...cliArgs.filter((a) => a === "--no-link")];
  return localRun(cmd);
}

// ---------------------------------------------------------------- principal

const held: Worker[] = [];
let lastTree = "";
function releaseAll(): void {
  for (const w of held.splice(0)) { cleanupSync(w); unlockSync(w); }
  rmSync(stage, { recursive: true, force: true });
  rmSync(join(ROOT, stageRel), { recursive: true, force: true });
}
process.on("exit", releaseAll);
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(sig, () => { releaseAll(); process.exit(130); });

function finish(worker: string, code: number): never {
  const total = (performance.now() - t0) / 1000;
  const stats = { worker, entry: relative(ROOT, entry), total, tree: lastTree, ...phases, code };
  if (options.verbose) {
    const f = (n: string): string => (phases[n] !== undefined ? `${phases[n]!.toFixed(1)}s` : "-");
    console.error(`[remote] ${worker}: setup ${f("setup")} sync ${f("sync")} (${phases.syncFiles ?? 0} arq, ${phases.syncKB ?? 0} KB) compile ${f("compile")} fetch ${f("fetch")} (${phases.fetchMB ?? 0} MB gz) link ${f("link")} total ${total.toFixed(1)}s tree ${lastTree}`);
  }
  if (options.statsFile) appendFileSync(options.statsFile, JSON.stringify(stats) + "\n");
  releaseAll();
  process.exit(code);
}

async function linkHere(): Promise<number> {
  if (options.asmOnly) return 0;
  if (noLink) {
    console.log(`Built assembly: ${asmPath}`);
    return 0;
  }
  const flags = [...passthroughFlags(), ...targetFlags()];
  const linkCmd = ["bun", "run", "cli.ts", "link", asmPath, "-o", output, ...flags];
  const lock = join(ROOT, ".cache/coord/cpu-lock.sh");
  const code = await timed("link", async () => localRun(process.env.NTSC_REMOTE_LINK_LOCK === "1" && existsSync(lock) ? ["zsh", lock, "remoto-link", "--", ...linkCmd] : linkCmd));
  if (code === 3) { console.log(`Built assembly: ${asmPath}`); return 0; }
  rmSync(linkJsonPath, { force: true });
  return code;
}

async function main(): Promise<void> {
  if (options.treeHashOnly) {
    const m = mapEntry();
    console.log(treeHash(buildIndex(), m.external ? "" : m.remoteRel));
    process.exit(0);
  }
  const order = options.workers.filter((id) => WORKERS[id]);
  const remoteIds = order.filter((id) => WORKERS[id]!.kind !== "local");
  const allowLocal = order.includes("local");
  if (remoteIds.length === 0) finish("local", runLocal());
  const mapped = mapEntry();
  const deadline = Date.now() + options.waitS * 1000;
  const tried = new Set<string>();
  for (;;) {
    let anyBusy = false;
    for (const id of remoteIds) {
      if (tried.has(id)) continue;
      const w = WORKERS[id]!;
      let locked = false;
      try { locked = await timed("lock", () => tryLock(w)); } catch (e) { log(`${id}: ${(e as Error).message}`); tried.add(id); continue; }
      if (!locked) { anyBusy = true; log(`${id}: ocupado`); continue; }
      held.push(w);
      try {
        const out = await runOnWorker(w, mapped);
        const retryable = out.kind === "infra-fail" || (out.kind === "compile-error" && /TS2307|ENOENT|no such file|Cannot find (module|file)|could not (read|open)|is not on this machine/i.test(stderrSeen));
        if (out.kind === "ok") { emitStderr(); finish(id, await linkHere()); }
        if (out.kind === "timeout") { emitStderr(); console.error(`Compilation failed: worker ${id} passou do teto (${out.note})`); finish(id, 124); }
        if (!retryable) {
          emitStderr();
          if (out.stdout) process.stdout.write(out.stdout);
          finish(id, out.rc);
        }
        log(`${id}: ${out.note ?? "falha"}; proximo worker`);
        stderrSeen = "";
      } catch (e) {
        log(`${id}: ${(e as Error).message}; proximo worker`);
      } finally {
        const idx = held.indexOf(w);
        if (idx >= 0) { held.splice(idx, 1); cleanupSync(w); unlockSync(w); }
      }
      tried.add(id);
    }
    const remaining = remoteIds.filter((id) => !tried.has(id));
    if (remaining.length === 0 || (anyBusy && Date.now() >= deadline)) {
      if (allowLocal) finish("local", runLocal());
      console.error("Compilation failed: nenhum worker remoto disponivel e `local` fora de NTSC_REMOTE_WORKERS");
      finish("none", 1);
    }
    await Bun.sleep(3000);
  }
}

await main();
