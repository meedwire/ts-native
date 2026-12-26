#!/usr/bin/env bun
/** Inventory and probe an unchanged, pinned Node.js test corpus. No shims. */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { join, resolve } from "node:path";
import ts from "typescript";

const ROOT = resolve(import.meta.dir, "../..");
const CACHE = join(ROOT, ".cache/node-compat");
const SOURCE = join(CACHE, "node");
const OUTPUT = join(ROOT, "out/node-compat");
const UPSTREAM = {
  repository: "https://github.com/nodejs/node.git",
  tag: "v22.22.2",
  commit: "2645dc73720b1b4f27c49f395d3c66025ce126cc",
};
const SAMPLE = [
  "test-assert.js", "test-buffer-bytelength.js", "test-buffer-concat.js",
  "test-buffer-isencoding.js", "test-event-emitter-add-listeners.js",
  "test-event-emitter-emit-context.js", "test-event-emitter-once.js",
  "test-path-basename.js", "test-path-dirname.js", "test-path-join.js",
  "test-net-isip.js", "test-util-inherits.js",
].map((file) => `test/parallel/${file}`);
const BUILTINS = new Set(builtinModules.map((name) => name.replace(/^node:/, "")));

interface CommandResult {
  command: string[];
  exitCode: number | null;
  signal: string | null;
  error: string | null;
  stdout: string;
  stderr: string;
}

function run(command: string, args: string[], cwd: string, timeout = 30_000): CommandResult {
  const result = spawnSync(command, args, {
    cwd, encoding: "utf8", timeout, killSignal: "SIGKILL", maxBuffer: 8 * 1024 * 1024,
  });
  return {
    command: [command, ...args], exitCode: result.status, signal: result.signal,
    error: result.error?.message ?? null,
    stdout: result.stdout ?? "", stderr: result.stderr ?? "",
  };
}

function succeeded(result: CommandResult): boolean {
  return result.exitCode === 0 && result.error === null && result.signal === null;
}

function requireSuccess(result: CommandResult): string {
  if (!succeeded(result)) {
    throw new Error(`${result.command.join(" ")}: ${result.error ?? ""}\n${result.stderr}\n${result.stdout}`);
  }
  return result.stdout.trim();
}

function stringFlag(name: string): string | undefined {
  return process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
}

function numberFlag(name: string, fallback: number): number {
  const value = stringFlag(name);
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new Error(`Invalid --${name}=${value}`);
  return parsed;
}

export function ensureSnapshot(): void {
  mkdirSync(CACHE, { recursive: true });
  // The monorepo is ESM; upstream Node's .js tests need their own CJS boundary.
  // This metadata is outside the checkout and does not change any test source.
  const boundary = join(CACHE, "package.json");
  if (existsSync(boundary)) {
    if (JSON.parse(readFileSync(boundary, "utf8")).type !== "commonjs") {
      throw new Error(`Expected a commonjs package boundary at ${boundary}`);
    }
  } else {
    writeFileSync(boundary, JSON.stringify({ private: true, type: "commonjs" }, null, 2) + "\n");
  }
  if (!existsSync(join(SOURCE, ".git"))) {
    requireSuccess(run("git", ["clone", "--depth=1", "--filter=blob:none", "--sparse",
      `--branch=${UPSTREAM.tag}`, UPSTREAM.repository, SOURCE], ROOT, 300_000));
  }
  const commit = requireSuccess(run("git", ["rev-parse", "HEAD"], SOURCE));
  if (commit !== UPSTREAM.commit) throw new Error(`Unexpected upstream HEAD: ${commit}`);
  requireSuccess(run("git", ["sparse-checkout", "set", "test", "tools", "doc/contributing"], SOURCE, 300_000));
  const changes = requireSuccess(run("git", ["status", "--porcelain", "--untracked-files=all"], SOURCE));
  if (changes) throw new Error(`Upstream checkout must be unchanged:\n${changes}`);
}

function inventoryEntry(file: string) {
  const bytes = readFileSync(join(SOURCE, file));
  const text = bytes.toString("utf8");
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const modules = new Set<string>();
  let commonJsCalls = 0;
  let dynamicModuleCalls = 0;
  function visit(node: ts.Node): void {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
        modules.add(node.moduleSpecifier.text);
      }
    }
    if (ts.isCallExpression(node)) {
      const isRequire = ts.isIdentifier(node.expression) && node.expression.text === "require";
      const isImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      if (isRequire) commonJsCalls++;
      if (isRequire || isImport) {
        const argument = node.arguments[0];
        if (argument && ts.isStringLiteralLike(argument)) modules.add(argument.text);
        else dynamicModuleCalls++;
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  const specifiers = [...modules].sort();
  return {
    file, suite: file.split("/")[1]!,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    commonJsCalls, dynamicModuleCalls, modules: specifiers,
    builtins: specifiers.map((name) => name.replace(/^node:/, ""))
      .filter((name) => BUILTINS.has(name)),
    usesCommonHarness: specifiers.some((name) => /(?:^|\/)common(?:\/|$)/.test(name)),
    flags: [...text.matchAll(/^\/\/ Flags:\s*(.*)$/gm)].map((match) => match[1]!),
  };
}

function increment(counts: Record<string, number>, key: string): void {
  counts[key] = (counts[key] ?? 0) + 1;
}

function compileOutcome(result: CommandResult): string {
  if (succeeded(result)) return "compiled";
  if (result.error || result.signal) return "compile-infrastructure-failure";
  if (`${result.stdout}\n${result.stderr}`.includes("entry não encontrado no programa")) {
    return "blocked-entry-format";
  }
  return "compile-rejected";
}

function main(): void {
  const supported = ["--inventory-only", "--filter=", "--limit=", "--timeout-ms="];
  for (const arg of process.argv.slice(2)) {
    if (!supported.some((flag) => flag.endsWith("=") ? arg.startsWith(flag) : arg === flag)) {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  const limit = numberFlag("limit", 12);
  const timeout = numberFlag("timeout-ms", 30_000);
  ensureSnapshot();
  mkdirSync(OUTPUT, { recursive: true });
  const tracked = requireSuccess(run("git", ["ls-files", "test"], SOURCE));
  // Entry candidates only: fixture/helper sources and non-JS suites are excluded.
  const entries = tracked.split("\n").filter((file) =>
    /\/test-[^/]+\.(?:js|cjs|mjs)$/.test(file) && !/^test\/(?:fixtures|common)\//.test(file),
  ).sort().map(inventoryEntry);
  const suites: Record<string, number> = {};
  const builtinUsage: Record<string, number> = {};
  for (const entry of entries) {
    increment(suites, entry.suite);
    for (const name of new Set(entry.builtins)) increment(builtinUsage, name);
  }
  const filter = stringFlag("filter");
  const selected = process.argv.includes("--inventory-only") ? [] :
    (filter === undefined ? SAMPLE.map((file) => {
      const entry = entries.find((candidate) => candidate.file === file);
      if (!entry) throw new Error(`Missing pinned sample: ${file}`);
      return entry;
    }) : entries.filter((entry) => entry.file.includes(filter))).slice(0, limit);
  if (filter !== undefined && !process.argv.includes("--inventory-only") && !selected.length) {
    throw new Error(`No tests match --filter=${filter}`);
  }
  const nodeVersion = requireSuccess(run("node", ["--version"], SOURCE));
  const compilerRevision = requireSuccess(run("git", ["rev-parse", "HEAD"], ROOT));
  const compilerChanges = requireSuccess(run("git", ["status", "--porcelain", "--untracked-files=all"], ROOT));
  const probes = selected.map((entry, index) => {
    const directory = join(OUTPUT, "probes", entry.file);
    mkdirSync(directory, { recursive: true });
    // Flagged tests require upstream runner substitution/metadata; keep them visible.
    // Inventory filters may also include suites requiring a source-built Node.
    const baseline = entry.flags.length ? null : run("node", [join(SOURCE, entry.file)], SOURCE, timeout);
    const compilation = run(process.execPath, ["run", join(ROOT, "cli.ts"), "compile",
      join(SOURCE, entry.file), "-o", join(directory, "native")], ROOT, timeout);
    const native = succeeded(compilation) ? run(join(directory, "native"), [], SOURCE, timeout) : null;
    const baselineSkipped = baseline !== null && /^1\.\.0\s+#.*skip/im.test(baseline.stdout);
    const baselineStatus = baseline === null ? "not-run-flags" : baselineSkipped ? "skipped" :
      succeeded(baseline) ? "passed" : "failed";
    const status = !succeeded(compilation) ? compileOutcome(compilation) :
      baselineStatus !== "passed" ? "baseline-unavailable" :
      native && succeeded(native) && native.stdout === baseline!.stdout && native.stderr === baseline!.stderr ?
        "execution-match-candidate" : "native-diverged";
    const result = { file: entry.file, sha256: entry.sha256, status, baselineStatus, baseline, compilation, native };
    writeFileSync(join(directory, "result.json"), JSON.stringify(result, null, 2) + "\n");
    console.log(`[node-compat] ${index + 1}/${selected.length} ${entry.file}: ${status} (node: ${baselineStatus})`);
    return result;
  });
  const outcomes: Record<string, number> = {};
  for (const probe of probes) increment(outcomes, probe.status);
  const report = {
    generatedAt: new Date().toISOString(), upstream: UPSTREAM, source: SOURCE,
    host: {
      nodeVersion, bunVersion: Bun.version, platform: process.platform, arch: process.arch,
      // Fingerprints disclose environmental differences without recording values/secrets.
      environmentFingerprints: Object.fromEntries(Object.entries(process.env)
        .filter(([name, value]) => value !== undefined &&
          (name.startsWith("NODE_") || name.startsWith("NTSC_") || name === "TZ"))
        .map(([name, value]) => [name, createHash("sha256").update(value!).digest("hex")])),
    },
    compiler: { revision: compilerRevision, dirty: compilerChanges !== "", changes: compilerChanges },
    selection: { filter: filter ?? null, limit, timeoutMs: timeout, policy: filter === undefined ? "curated-sample" : "substring" },
    inventory: { total: entries.length, suites, builtinUsage,
      withCommonJs: entries.filter((entry) => entry.commonJsCalls > 0).length,
      withCommonHarness: entries.filter((entry) => entry.usesCommonHarness).length, entries },
    probes, outcomes,
    caveat: "Static inventory is not support. Execution matches are candidates, not a Node.js conformance score; assertions and upstream runner requirements must be verified before promoting them.",
  };
  writeFileSync(join(OUTPUT, "report.json"), JSON.stringify(report, null, 2) + "\n");
  const sortedBuiltins = Object.entries(builtinUsage).sort((a, b) => b[1] - a[1]);
  const markdown = [
    "# Diagnóstico Node.js × ts-native", "",
    `Corpus: ${UPSTREAM.tag}, commit \`${UPSTREAM.commit}\`.`,
    `Host: Node ${nodeVersion}, Bun ${Bun.version}, ${process.platform}/${process.arch}.`,
    `Compilador: \`${compilerRevision}\`; alterações locais: ${compilerChanges !== ""}.`, "",
    `${entries.length} entradas inventariadas; ${probes.length} tentativas originais.`,
    `${report.inventory.withCommonJs} com require; ${report.inventory.withCommonHarness} com test/common (análise estática direta).`, "",
    "| Teste | Node | ts-native |", "| --- | --- | --- |",
    ...probes.map((probe) => `| ${probe.file} | ${probe.baselineStatus} | ${probe.status} |`), "",
    "## Builtins referenciados diretamente", "",
    "| Módulo | Entradas |", "| --- | ---: |",
    ...sortedBuiltins.map(([name, count]) => `| ${name} | ${count} |`), "",
    "Inventário não mede suporte. Falha de entrada .js não mede semântica TypeScript.",
    "Saídas, comandos, sinais e erros completos estão em report.json e probes/*/result.json.",
    "Não há conversões, mocks ou substituições de assertions. Resultados de execução coincidentes exigem revisão antes de virar evidência de conformidade.", "",
  ].join("\n");
  writeFileSync(join(OUTPUT, "report.md"), markdown);
  console.log(`[node-compat] ${entries.length} entries; outcomes: ${JSON.stringify(outcomes)}`);
  console.log(`[node-compat] ${join(OUTPUT, "report.md")}`);
  // Compatibility gaps are diagnostic results; fetch/tool/report errors fail the run.
}

if (import.meta.main) try { main(); } catch (error) {
  console.error(`[node-compat] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
