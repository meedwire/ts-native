/**
 * Fast type ruler for the ported Node tests: every front-end error (Strong,
 * annotations, TypeScript) of each test that does not compile, at once and
 * without lowering, grouped by cause and owner, with how many tests each cause
 * blocks and how many tests would compile if only one owner's causes went away.
 *
 *   bun run scripts/dev/type-backlog.ts --modules=http,net,tls,https,http2 [--out=.cache/coord/type-backlog]
 *
 * Tests: tests/node/parallel/test-<module>-*.ts, minus "Out of reach" ports and,
 * when the module's latest `.cache/coord/report-reguaN-<module>.json` exists,
 * minus the tests that ruler saw compile or saw fail under Node itself.
 * Tests in `tests/node/out-of-scope.json` (out of the goal) are not analyzed: they
 * are counted per module and leave the denominator of "% in-scope" (raw % kept).
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "fs";
import { basename, resolve } from "path";
import { formatModuleTable, loadOutOfScope, type ModuleCounts } from "../node-compat/out-of-scope.ts";
import { compileToAssembly, createCompilerSession, type CompilerDiagnostic } from "../../packages/ts-native-compiler/src/index.ts";

const ROOT = resolve(import.meta.dir, "../..");
const args = process.argv.slice(2);
const option = (name: string, fallback: string): string =>
  args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const modules = option("modules", "http,net,tls,https,http2").split(",").filter(Boolean);
const outBase = resolve(ROOT, option("out", ".cache/coord/type-backlog"));
/** `--emit`: also lower and emit the tests the front-end accepts (emission errors are the compiler's). */
const withEmit = args.includes("--emit");
const emittedNow: string[] = [];
const outOfScope = loadOutOfScope(ROOT);
const moduleCounts: { module: string; counts: ModuleCounts }[] = [];
const nativeTypes = readFileSync(resolve(ROOT, "packages/ts-native-types/index.d.ts"), "utf8");

type Owner = "@meedwire/ts-native-types" | "porte: strict" | "porte: tipos" | "compilador";

interface Cause {
  key: string;
  owner: Owner;
  code: string;
  example: string;
  tests: Set<string>;
}

/** The latest ruler report of a module: test -> { compiled, node }. */
function latestReport(module: string): Map<string, { compiled: boolean; node: boolean }> | null {
  const dir = resolve(ROOT, ".cache/coord");
  const files = readdirSync(dir)
    .map((name) => /^report-regua(\d+)-(\w+)\.json$/.exec(name))
    .filter((match): match is RegExpExecArray => match !== null && match[2] === module)
    .sort((a, b) => Number(b[1]) - Number(a[1]));
  if (files.length === 0) return null;
  const report = JSON.parse(readFileSync(resolve(dir, files[0]![0]), "utf8")) as {
    outcomes: { test: string; module: string; compiled: boolean; node: boolean }[];
  };
  const out = new Map<string, { compiled: boolean; node: boolean }>();
  for (const outcome of report.outcomes) if (outcome.module === module) out.set(outcome.test, outcome);
  return out;
}

/** Type names a message cites that the native types declare. */
function citesNativeType(message: string): boolean {
  const names = [...message.matchAll(/'([A-Za-z_$][\w$]*)(?:<[^']*>)?(?:\[\])?'|type '([A-Za-z_$][\w$.]*)/g)]
    .map((match) => (match[1] ?? match[2] ?? "").split(".").pop()!)
    .filter((name) => name.length > 1);
  return names.some((name) =>
    new RegExp(`(?:class|interface|type|function|const)\\s+${name.replace(/\$/g, "\\$")}\\b`).test(nativeTypes));
}

const PORT_TYPE_CODES = new Set(["TS7005", "TS7006", "TS7022", "TS7023", "TS7024", "TS7031", "TS7034", "TS7017", "TS7053",
  "TS2683", "TS18046", "TS18047", "TS18048", "TS18049", "TS2571", "TS2775", "TS2532", "TS2454", "TS2300", "TS2304"]);

/** Who fixes it: the ported test (tests/node), the native types, or the compiler. */
function ownerOf(diagnostic: CompilerDiagnostic): Owner {
  if (diagnostic.source === "strict") {
    // A construct the language does not implement yet is the compiler's to add.
    if (/ainda não é suportad|não é suportad[oa] ainda|not supported yet/.test(diagnostic.message)) return "compilador";
    const at = /at (\S+):\d+:\d+/.exec(diagnostic.formatted)?.[1] ?? diagnostic.file ?? "";
    return at.includes("/tests/node/") ? "porte: strict" : "compilador";
  }
  if (diagnostic.source !== "typescript") return "compilador";
  const file = diagnostic.file ?? "";
  if (file.includes("packages/ts-native-types") || file.includes("packages/ts-native-compiler")) return "compilador";
  if (PORT_TYPE_CODES.has(diagnostic.code ?? "")) return "porte: tipos";
  // A class called without `new` (tls.Server(...)) is a type error in @types/node too, and `new`
  // gives the same result: the port adds it.
  if (diagnostic.code === "TS2348") return "porte: tipos";
  // A member missing on a module object (`{ Hash: typeof Hash; ... }`, the default import).
  if (/does not exist on type '\{[^']*typeof /.test(diagnostic.message)) return "@meedwire/ts-native-types";
  return citesNativeType(specificLine(diagnostic)) ? "@meedwire/ts-native-types" : "porte: tipos";
}

/** The line that says what is wrong: for an overload failure, the last overload's own error. */
function specificLine(diagnostic: CompilerDiagnostic): string {
  const lines = diagnostic.message.split("\n").map((line) => line.trim()).filter((line) => line.length > 0);
  if (diagnostic.code !== "TS2769") return lines[0] ?? "";
  const detail = lines.filter((line) => !/^(No overload matches|The last overload|Overload \d+ of \d+)/.test(line));
  return detail[detail.length - 1] ?? lines[0] ?? "";
}

/** The cause without positions and per-test literals: what one fix removes. */
function causeKey(diagnostic: CompilerDiagnostic, owner: Owner): string {
  const first = (diagnostic.code === "TS2769" ? "No overload: " + specificLine(diagnostic) : diagnostic.message.split("\n")[0]!)
    .replace(/ at \/\S+/g, "")
    .replace(/\(\d+(?:,\d+)*\)/g, "(…)")
    .replace(/"[^"]{24,}"/g, "\"…\"")
    .slice(0, 220);
  return `${owner} | ${diagnostic.code ?? diagnostic.source} | ${first}`;
}

const session = createCompilerSession();
const causes = new Map<string, Cause>();
const perTest = new Map<string, { owners: Set<Owner>; count: number }>();
let compiledNow = 0;
let considered = 0;
const started = Date.now();

for (const module of modules) {
  const report = latestReport(module);
  const files = readdirSync(resolve(ROOT, "tests/node/parallel"))
    .filter((name) => name.startsWith(`test-${module}-`) && name.endsWith(".ts"))
    .sort();
  let rawOutOfScopePassing = 0;
  const counts: ModuleCounts = { total: files.length, outOfScope: 0, inScope: 0, passing: 0 };
  for (const name of files) {
    const test = name.slice(0, -3);
    const path = resolve(ROOT, "tests/node/parallel", name);
    if (test in outOfScope) {
      counts.outOfScope++;
      // Not analyzed, but its compile state still feeds the raw %.
      const raw = report?.get(test)?.compiled ?? compileToAssembly({ entry: path, diagnosticsOnly: true }, session).diagnostics.every((diagnostic) => diagnostic.severity !== "error");
      if (raw) rawOutOfScopePassing++;
      continue;
    }
    if (/^\/\/ Out of reach:/m.test(readFileSync(path, "utf8"))) continue;
    const seen = report?.get(test);
    if (seen && seen.compiled) counts.passing++;
    if (seen && (seen.compiled || !seen.node)) continue;
    considered++;
    const result = compileToAssembly({ entry: path, diagnosticsOnly: true }, session);
    let errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
    if ((result.success || errors.length === 0) && withEmit) {
      // Lowering and emission (no assembler, no linker): `Unresolved identifier` and the like.
      try {
        const full = compileToAssembly({ entry: path }, session);
        errors = full.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
        if (!full.success && errors.length === 0) errors = [{ severity: "error", source: "compiler", message: "compile failed", formatted: "compile failed" }];
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        errors = [{ severity: "error", source: "compiler", message, formatted: message }];
      }
    }
    if (errors.length === 0) {
      compiledNow++;
      counts.passing++;
      emittedNow.push(test);
      continue;
    }
    const owners = new Set<Owner>();
    for (const diagnostic of errors) {
      const owner = ownerOf(diagnostic);
      owners.add(owner);
      const key = causeKey(diagnostic, owner);
      const cause = causes.get(key) ?? { key, owner, code: diagnostic.code ?? diagnostic.source, example: `${test}: ${diagnostic.formatted.slice(0, 300)}`, tests: new Set<string>() };
      cause.tests.add(test);
      causes.set(key, cause);
    }
    perTest.set(test, { owners, count: errors.length });
  }
  counts.inScope = counts.total - counts.outOfScope;
  counts.rawPassing = counts.passing + rawOutOfScopePassing;
  moduleCounts.push({ module, counts });
  console.error(`[type-backlog] ${module}: ${considered} considerados até aqui, ${((Date.now() - started) / 1000).toFixed(0)} s`);
}

const ranked = [...causes.values()].sort((a, b) => b.tests.size - a.tests.size);
const blockedOnlyBy = (owner: Owner): number => [...perTest.values()].filter((entry) => entry.owners.size === 1 && entry.owners.has(owner)).length;
const withoutOwner = (owner: Owner): number => [...perTest.values()].filter((entry) => !entry.owners.has(owner)).length;
const owners: Owner[] = ["@meedwire/ts-native-types", "compilador", "porte: strict", "porte: tipos"];

const lines: string[] = [];
lines.push(`# Régua rápida de tipos (${new Date().toISOString().slice(0, 16)})`, "");
lines.push(`Módulos: ${modules.join(", ")}. Testes considerados: ${considered}; já compilam agora: ${compiledNow}; não compilam: ${perTest.size}.`, "");
lines.push("Por módulo (compilam = o relatório da régua mais nova + os que compilam agora; % in-scope sobre os que estão na meta, % raw sobre o total):", "", "```", ...formatModuleTable(moduleCounts, "compile"), "```", "");
lines.push("| dono | testes que só ele bloqueia | testes sem erro dele | causas |", "|---|---|---|---|");
for (const owner of owners) {
  lines.push(`| ${owner} | ${blockedOnlyBy(owner)} | ${withoutOwner(owner)} | ${ranked.filter((cause) => cause.owner === owner).length} |`);
}
lines.push("", "## Causas por número de testes", "");
for (const cause of ranked.slice(0, 150)) {
  lines.push(`- **${cause.tests.size}** · ${cause.key}`, `  - ex.: ${cause.example.replace(/\n/g, " ")}`);
}
writeFileSync(`${outBase}.md`, lines.join("\n") + "\n");
writeFileSync(`${outBase}.json`, JSON.stringify({
  modules, considered, compiledNow, emittedNow,
  tests: Object.fromEntries([...perTest].map(([test, entry]) => [test, { owners: [...entry.owners], errors: entry.count }])),
  causes: ranked.map((cause) => ({ key: cause.key, owner: cause.owner, code: cause.code, tests: [...cause.tests].sort(), example: cause.example })),
}, null, 1));
console.log(lines.slice(0, 15).join("\n"));
console.log(`[type-backlog] ${basename(outBase)}.md/.json escritos em ${((Date.now() - started) / 1000).toFixed(0)} s`);
