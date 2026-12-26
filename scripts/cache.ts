/**
 * What the project takes on the disk, and what of it can go.
 *
 *   bun run cache                       the cache of the machine, and what each checkout and the temporary folder of the system hold
 *   bun run cache clean                 empties the cache of the machine, the outputs of the tools in this checkout and the old temporaries
 *   bun run cache clean <folder>...     and these folders of `.cache` or `artifacts`, of any checkout
 *   bun run cache clean --dry [...]     only says what would go
 *
 * Never goes: a folder with a checkout or a versioned file in it, one that a process that runs has in its command, `.cache/coord`.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { boundedFolder, bytesOf, cacheEntries, cacheLimit, cacheRoot, clearCache, lastWritten, scratchRoot } from "../packages/ts-native-compiler/src/pipeline/cache-root.ts";

/** What each tool leaves in `.cache`: it makes it again when it needs it. */
const TOOLS = new Map([
  ["ui-chrome", "test:ui-chrome, antes do cache da máquina"], ["check-ui", "check:ui, antes do cache da máquina"], ["ntsc", "check:compiler, antes do cache da máquina"],
  ["build-cache", "digest das fontes"], ["remote", "remote-compile"], ["type-backlog", "type-backlog"],
]);
const KNOWN = new Map([
  ["mem", "índice da memória do agente"], ["node-compat", "testes do Node baixados e o que o Node respondeu"], ["native-parity", "benchmarks/native-parity"], ["fuzz", "programas que falharam em scripts/fuzz"],
  ["coord", "trava de CPU e planos: não sai"],
]);
const NEVER = "coord", DAY = 86_400_000;
/** The names that tools and tests of the project gave to folders in the temporary folder of the system. */
const TEMPORARY = /^(ntui-|ntsc-|ntwg-|ts-native-|quad-(programs|stages)-|d3d12-layout-|accessor-scan-|run-on-art-)/;

export interface Held { path: string; bytes: number; origin: string; again: boolean }

function said(command: string, args: string[], cwd?: string): string {
  return spawnSync(command, args, { cwd, encoding: "utf8", maxBuffer: 1 << 28 }).stdout ?? "";
}
export function checkouts(from: string): string[] {
  return said("git", ["worktree", "list", "--porcelain"], from).split("\n").filter((line) => line.startsWith("worktree ")).map((line) => line.slice(9)).filter((path) => existsSync(path));
}
export function heldBy(checkout: string): Held[] {
  const inside = (folder: string) => existsSync(join(checkout, folder)) ? readdirSync(join(checkout, folder)) : [];
  return [
    ...inside(".cache").map((name) => ({ path: join(checkout, ".cache", name), origin: TOOLS.get(name) ?? KNOWN.get(name) ?? "prova feita à mão", again: TOOLS.has(name) })),
    ...inside("artifacts").map((name) => ({ path: join(checkout, "artifacts", name), origin: "run-example", again: false })),
  ].map((one) => ({ ...one, bytes: bytesOf(one.path) })).sort((a, b) => b.bytes - a.bytes);
}
export function temporaries(folder = tmpdir(), now = Date.now()): Held[] {
  return readdirSync(folder).filter((name) => TEMPORARY.test(name)).map((name) => join(folder, name))
    .map((path) => ({ path, bytes: bytesOf(path), origin: "temporário", again: now - lastWritten(path) > DAY }));
}

function hasCheckout(folder: string): boolean {
  try {
    return readdirSync(folder, { withFileTypes: true }).some((one) => one.name === ".git" || one.isDirectory() && hasCheckout(join(folder, one.name)));
  } catch { return false; }
}
/** Why a folder cannot go. */
export function refusal(path: string, roots: readonly string[], commands: string): string | undefined {
  const root = roots.filter((one) => path.startsWith(one + sep)).sort((a, b) => b.length - a.length)[0];
  if (root !== undefined) {
    const [top, name] = relative(root, path).split(sep);
    if (top !== ".cache" && top !== "artifacts" || name === undefined) return "não é uma pasta de dentro de .cache nem de artifacts";
    if (top === ".cache" && name === NEVER) return "guarda a trava de CPU e planos";
    if (said("git", ["ls-files", "--", path], root) !== "") return "tem arquivo versionado";
  } else if (relative(realpathSync(tmpdir()), path).includes(sep) || !TEMPORARY.test(relative(realpathSync(tmpdir()), path))) return "não é deste projeto";
  if (!existsSync(path)) return "não existe";
  if (hasCheckout(path)) return "tem um checkout do git dentro";
  if (commands.includes(path)) return "um processo em execução a usa";
  return undefined;
}

export const size = (bytes: number): string => bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${(bytes / 1e6).toFixed(0)} MB`;
export const sum = (held: readonly { bytes: number }[]): number => held.reduce((all, one) => all + one.bytes, 0);

function show(root: string): void {
  const entries = cacheEntries();
  console.log(`cache da máquina  ${cacheRoot()}  ${size(sum(entries))} de ${size(cacheLimit())}`);
  for (const [kind, held] of Map.groupBy(entries, (one) => one.kind)) console.log(`  ${size(sum(held)).padStart(8)}  ${kind} (${held.length})`);
  console.log(`  ${size(bytesOf(boundedFolder(""))).padStart(8)}  com limite próprio\n  ${size(bytesOf(scratchRoot())).padStart(8)}  trabalho de processos em execução`);
  for (const checkout of checkouts(root)) {
    const held = heldBy(checkout), big = held.slice(0, 15).filter((one) => one.bytes >= 2e7);
    if (big.length === 0) continue;
    console.log(`\n${checkout}  ${size(sum(held))}`);
    for (const one of big) console.log(`  ${size(one.bytes).padStart(8)}  ${relative(checkout, one.path)}  ${one.origin}${one.again ? "  [clean]" : ""}`);
    if (held.length > big.length) console.log(`  ${size(sum(held.slice(big.length))).padStart(8)}  outras ${held.length - big.length}`);
  }
  const old = temporaries();
  console.log(`\n${tmpdir()}  ${size(sum(old))} em ${old.length} temporários deste projeto, ${size(sum(old.filter((one) => one.again)))} sem uso há um dia  [clean]`);
}

function clean(root: string, named: readonly string[], dry: boolean): number {
  const roots = checkouts(root).map((one) => realpathSync(one)), commands = said("ps", ["-axo", "command"]), here = realpathSync(root);
  const known = [...heldBy(here).filter((one) => one.again), ...temporaries(realpathSync(tmpdir())).filter((one) => one.again)].map((one) => one.path);
  let freed = 0, refused = 0;
  for (const path of [...known, ...named.map((one) => existsSync(one) ? realpathSync(one) : resolve(one))]) {
    const why = refusal(path, roots, commands);
    if (why !== undefined) {
      if (named.length > 0 || !why.startsWith("um processo")) refused += 1;
      console.log(`fica  ${path}: ${why}`);
      continue;
    }
    const bytes = bytesOf(path);
    if (!dry) rmSync(path, { recursive: true, force: true });
    freed += bytes;
    if (bytes >= 5e6) console.log(`${dry ? "sairia" : "saiu"}  ${size(bytes).padStart(8)}  ${path}`);
  }
  const swept = dry ? { freed: sum(cacheEntries()), left: 0 } : clearCache();
  console.log(`${dry ? "sairiam" : "saíram"} ${size(freed + swept.freed)}, ${size(swept.freed)} do cache da máquina${swept.left > 0 ? ` (${size(swept.left)} em uso ficam)` : ""}`);
  return refused === 0 ? 0 : 1;
}

if (import.meta.main) {
  const args = process.argv.slice(2), root = resolve(import.meta.dir, "..");
  if (args[0] === undefined) show(root);
  else if (args[0] === "clean") process.exitCode = clean(root, args.slice(1).filter((one) => one !== "--dry"), args.includes("--dry"));
  else { console.error("uso: bun run cache [clean [--dry] [pasta...]]"); process.exitCode = 1; }
}
