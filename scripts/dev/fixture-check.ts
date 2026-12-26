#!/usr/bin/env bun
/**
 * One fixture against Node, in every mode (`--jobs=N` at once, 2 by default): Node's stdout (through the
 * native:* loader) is the expected output; ts-native compiles for arm64 and
 * x86_64 at O0 and O2, runs, and compares; ARMv7 must compile.
 *
 *   bun run scripts/dev/fixture-check.ts fixtures/checks/language/x.ts [more.ts ...]
 *   ... --register --id=language_x --desc="..." --desc-o2="..." --md="pt-BR row" --md-o2="..."
 *
 * Fora do macOS (celular Linux musl arm64) o link e o do proprio `cli.ts compile` e as arquiteturas que o host nao executa saem como SKIP (nao reprovam).
 * --register appends the run + O2 matrix entries (stdoutOrdered = Node's lines)
 * and the two FEATURE_MATRIX.md rows, without reformatting either file.
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { compileCommand } from "../lib/compile-cmd.ts";

const ROOT = resolve(import.meta.dir, "../..");
const OUT = join(ROOT, "out/dev/fixture-check");
mkdirSync(OUT, { recursive: true });
const args = process.argv.slice(2);
const option = (name: string): string | undefined => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const fixtures = args.filter((arg) => !arg.startsWith("--"));
const AT_ONCE = Math.max(1, Number(option("jobs") ?? 2));

function exec(cmd: string, argv: string[], timeoutMs = 300_000): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((done) => {
    const child = spawn(cmd, argv, { cwd: ROOT });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
    child.on("close", (status) => { clearTimeout(timer); done({ status, stdout, stderr }); });
  });
}

function firstError(text: string): string {
  return text.split("\n").find((line) => /\[compile\]|error|Error/.test(line))?.slice(0, 220) ?? text.slice(0, 220);
}

async function mode(fixture: string, expected: string, arch: "arm64" | "x86_64", opt: "O0" | "O2"): Promise<string> {
  const name = `${basename(fixture, ".ts")}-${arch}-${opt}`;
  const base = join(OUT, name);
  if (process.platform !== "darwin") {
    // Linux (celular, musl arm64): o proprio `cli.ts compile` monta e linka; so a arquitetura do host executa.
    if (arch !== process.arch) return `${arch} ${opt} SKIP (host ${process.arch} nao executa ${arch})`;
    const native = await exec("bun", [...compileCommand().slice(1), fixture, "-o", base, `--arch=${arch}`, `-${opt}`]);
    if (native.status !== 0) return `${arch} ${opt} COMPILE_FAIL ${firstError(native.stdout + native.stderr)}`;
    const ran = await exec(base, [], 60_000);
    if (ran.stdout === expected && ran.status === 0) return `${arch} ${opt} SAME`;
    const gotLines = ran.stdout.split("\n");
    const wantLines = expected.split("\n");
    const at = gotLines.findIndex((line, i) => line !== wantLines[i]);
    return `${arch} ${opt} DIFF exit=${ran.status} line ${at + 1}: got "${gotLines[at] ?? ""}" want "${wantLines[at] ?? ""}"`;
  }
  const compile = await exec("bun", [...compileCommand().slice(1), fixture, "-o", base, `--arch=${arch}`, `-${opt}`, "--no-link"]);
  if (compile.status !== 0) return `${arch} ${opt} COMPILE_FAIL ${firstError(compile.stdout + compile.stderr)}`;
  const link = await exec("clang", ["-arch", arch, "-nostdlib", "-lSystem", `${base}.s`, "-o", base]);
  if (link.status !== 0) return `${arch} ${opt} LINK_FAIL ${firstError(link.stderr)}`;
  const run = await exec("arch", [`-${arch}`, base], 60_000);
  if (run.stdout === expected && run.status === 0) return `${arch} ${opt} SAME`;
  const got = run.stdout.split("\n");
  const want = expected.split("\n");
  const index = got.findIndex((line, i) => line !== want[i]);
  return `${arch} ${opt} DIFF exit=${run.status} line ${index + 1}: got "${got[index] ?? ""}" want "${want[index] ?? ""}"`;
}

function insertMatrixEntries(entries: object[]): void {
  const path = join(ROOT, "feature-matrix.json");
  const text = readFileSync(path, "utf8");
  const ids = new Set((JSON.parse(text).features as { id: string }[]).map((entry) => entry.id));
  const fresh = entries.filter((entry) => !ids.has((entry as { id: string }).id));
  if (fresh.length === 0) return;
  const close = text.trimEnd().lastIndexOf("]");
  const head = text.slice(0, close).trimEnd();
  const chunks = fresh.map((entry) => JSON.stringify(entry, null, 2).split("\n").map((line) => "    " + line).join("\n"));
  const out = `${head},\n${chunks.join(",\n")}\n  ${text.slice(close).trimStart()}`;
  JSON.parse(out);
  writeFileSync(path, out.endsWith("\n") ? out : out + "\n");
}

function insertMarkdownRows(rows: string[]): void {
  const path = join(ROOT, "documentation/reference/FEATURE_MATRIX.md");
  const lines = readFileSync(path, "utf8").split("\n");
  // After the last `language_` row: the language block of the table.
  let anchor = -1;
  lines.forEach((line, index) => { if (line.startsWith("| `language_")) anchor = index; });
  if (anchor < 0) throw new Error("FEATURE_MATRIX.md: no language row to anchor on");
  const missing = rows.filter((row) => !lines.includes(row));
  lines.splice(anchor + 1, 0, ...missing);
  writeFileSync(path, lines.join("\n"));
}

/** The `// Flags:` line of a fixture (Node's own test runner passes them to node). */
function fixtureFlags(fixture: string): string[] {
  return /^\/\/ Flags:(.*)$/m.exec(readFileSync(fixture, "utf8"))?.[1]?.trim().split(/\s+/).filter((flag) => flag.length > 0) ?? [];
}

let failed = false;
for (const fixture of fixtures) {
  const node = spawnSync("node", [...fixtureFlags(fixture), "--import", join(ROOT, "scripts/node-compat/register-native.mjs"), "--experimental-transform-types", "--no-warnings", fixture], {
    cwd: ROOT, encoding: "utf8", timeout: 60_000,
  });
  if (node.status !== 0) {
    console.log(`${fixture}: Node failed: ${firstError(node.stdout + node.stderr)}`);
    failed = true;
    continue;
  }
  const expected = node.stdout;
  const modes: (() => Promise<string>)[] = [
    () => mode(fixture, expected, "arm64", "O0"),
    () => mode(fixture, expected, "arm64", "O2"),
    () => mode(fixture, expected, "x86_64", "O0"),
    () => mode(fixture, expected, "x86_64", "O2"),
    () => exec("bun", [...compileCommand().slice(1), fixture, "-o", join(OUT, basename(fixture, ".ts") + "-armv7"), "--arch=armv7", "--platform=android", "--format=elf", "--artifact=shared", "--no-link"])
      .then((result) => (result.status === 0 ? "armv7 compile OK" : `armv7 COMPILE_FAIL ${firstError(result.stdout + result.stderr)}`)),
  ];
  const results: string[] = [], waiting = [...modes.entries()];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) results[next[0]] = await next[1]();
  }));
  const passes = (line: string): boolean => line.endsWith("SAME") || line === "armv7 compile OK" || line.includes(" SKIP ");
  const ok = results.every(passes);
  failed ||= !ok;
  console.log(`${ok ? "OK  " : "FAIL"} ${fixture}`);
  for (const line of results) if (!line.endsWith("SAME") && line !== "armv7 compile OK") console.log(`     ${line}`);
  if (ok && results.some((line) => line.includes(" SKIP "))) console.log("     (modos SKIP: o host nao os executa; nao reprovam)");
  if (ok && args.includes("--register")) {
    const id = option("id");
    const desc = option("desc");
    if (!id || !desc) throw new Error("--register needs --id and --desc");
    const lines = expected.split("\n").filter((line) => line.length > 0);
    const marker = lines[lines.length - 1]!;
    const entry = (o2: boolean) => ({
      id: o2 ? `${id}_o2` : id,
      feature: o2 ? (option("desc-o2") ?? `${desc} at O2: same Node-identical output`) : desc,
      status: "supported",
      mode: "run",
      fixture,
      assertions: { exitCode: 0, stdoutOrdered: lines, stdoutIncludes: [marker] },
      ...(o2 ? { optLevel: "O2" } : {}),
      quick: true,
    });
    insertMatrixEntries([entry(false), entry(true)]);
    const md = option("md");
    if (md) {
      const row = (rowId: string, text: string) => `| \`${rowId}\` | ${text} | \`supported\` | \`run\` | \`${fixture}\` |`;
      insertMarkdownRows([row(id, md), row(`${id}_o2`, option("md-o2") ?? `${md} (O2)`)]);
    }
    console.log(`     registered ${id} (+_o2)`);
  }
}
process.exit(failed ? 1 : 0);
