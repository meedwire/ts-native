/**
 * The "out of scope" list of the Node compatibility rulers: ported Node tests
 * that exist only because of Node's dynamism or of an API ts-native decided
 * NOT to offer. They leave the denominator of the percentage (the raw
 * percentage is still reported). The list is `tests/node/out-of-scope.json`:
 *
 *   { "<test name, no .ts>": { "reason": "<category>", "detail": "<one line>" } }
 *
 * Entry rule: only a decision on record (KNOWN_ISSUES) or a test whose ONLY
 * remaining cause is internal/dynamic. Pending porting work is not out of scope.
 * Besides the JSON, tests that mention the interpreter path are added automatically (see below).
 * Read by `scripts/node-compat/node-compat-ported.ts` and `scripts/dev/type-backlog.ts`.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const OUT_OF_SCOPE_CATEGORIES = ["gc-global", "execpath-interpreter", "node-internal", "strong-dynamic"] as const;
export type OutOfScopeCategory = (typeof OUT_OF_SCOPE_CATEGORIES)[number];

export interface OutOfScopeEntry {
  reason: OutOfScopeCategory;
  detail: string;
}

/** Test name (file name without `.ts`) to its entry. */
export type OutOfScopeList = Readonly<Record<string, OutOfScopeEntry>>;

function isCategory(value: unknown): value is OutOfScopeCategory {
  return OUT_OF_SCOPE_CATEGORIES.some((category) => category === value);
}

/**
 * Static guard against the self-spawn fork bomb (KNOWN_ISSUES §263). A test that relaunches the
 * interpreter (`spawn(process.execPath, [...])`) relaunches ITSELF once native. We cannot tell
 * "reads the value" from "passes it to spawn" by text, so ANY mention of `execPath`, `argv0`,
 * `execArgv` or `process.argv[0]` in the test file itself (not in `tests/node/common`) counts.
 * False positives are accepted; a false negative is not. Comments are ignored.
 */
const SELF_SPAWN_PATTERN = /\b(?:execPath|argv0|execArgv)\b|\bprocess\s*\.\s*argv\s*(?:\[\s*0\s*\]|\.\s*(?:at|shift)\b)|\[[^\]\n]*\]\s*=\s*process\s*\.\s*argv\b|\bprocess\s*\[\s*['"`]argv['"`]\s*\]\s*\[\s*0\s*\]/;

/**
 * Tests whose source mentions the interpreter path but was VERIFIED (by reading it) to only read or
 * compare the value, never to hand it to spawn/exec/fork. test name -> why it is safe.
 */
export const EXECPATH_SAFE: Readonly<Record<string, string>> = {
  "test-http2-respond-with-file-connection-abort": "lido inteiro: process.execPath só é o ARQUIVO servido por respondWithFile; não há spawn/exec/fork",
  "test-http2-tls-disconnect": "lido inteiro: process.execPath só é o arquivo lido por createReadStream; o único spawn é de `h2load`",
};

/** Source without comments (a `//` only counts as a comment at the start of a line or after whitespace). */
export function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
}

/** 1-based line and text of the first reference to the interpreter path, or undefined. */
export function findSelfSpawnReference(source: string): { line: number; text: string } | undefined {
  const lines = stripComments(source).split("\n");
  const index = lines.findIndex((line) => SELF_SPAWN_PATTERN.test(line));
  return index < 0 ? undefined : { line: index + 1, text: lines[index]!.trim().slice(0, 80) };
}

/** Entries that run the native binary against itself: only `--allow-self-spawn` runs them. */
export function isSelfSpawn(entry: OutOfScopeEntry): boolean {
  return entry.reason === "execpath-interpreter";
}

/** Loads and validates the list; a name with no ported test, a bad category or an empty detail is an error. */
export function loadOutOfScope(root: string): OutOfScopeList {
  const file = join(root, "tests/node/out-of-scope.json");
  if (!existsSync(file)) return {};
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error(`${file}: expected an object`);
  const ported = new Set(readdirSync(join(root, "tests/node/parallel")).filter((name) => name.endsWith(".ts")).map((name) => name.slice(0, -3)));
  const list: Record<string, OutOfScopeEntry> = {};
  for (const [test, entry] of Object.entries(parsed)) {
    if (!ported.has(test)) throw new Error(`${file}: "${test}" is not a ported test (tests/node/parallel/${test}.ts)`);
    if (typeof entry !== "object" || entry === null) throw new Error(`${file}: "${test}": expected { reason, detail }`);
    const reason: unknown = Reflect.get(entry, "reason");
    const detail: unknown = Reflect.get(entry, "detail");
    if (!isCategory(reason)) throw new Error(`${file}: "${test}": reason must be one of ${OUT_OF_SCOPE_CATEGORIES.join(", ")}`);
    if (typeof detail !== "string" || detail.trim().length === 0) throw new Error(`${file}: "${test}": detail is required`);
    list[test] = { reason, detail };
  }
  // The automatic entries never override a manual one (which carries its own, better detail).
  for (const test of ported) {
    if (test in list || test in EXECPATH_SAFE) continue;
    const reference = findSelfSpawnReference(readFileSync(join(root, "tests/node/parallel", `${test}.ts`), "utf8"));
    if (reference) list[test] = { reason: "execpath-interpreter", detail: `automático: linha ${reference.line} usa o caminho do interpretador (\`${reference.text}\`); no nativo vira bomba de fork (KNOWN_ISSUES §263)` };
  }
  return list;
}

export interface ModuleCounts {
  total: number;
  outOfScope: number;
  inScope: number;
  passing: number;
  /** Passes counting the out-of-scope tests too (the old, raw numerator); defaults to `passing`. */
  rawPassing?: number;
}

/** Percent with one decimal; 0 when the denominator is 0. */
export function percent(part: number, whole: number): number {
  return whole === 0 ? 0 : Math.round((part / whole) * 1000) / 10;
}

/** `module total out inScope pass %scope %raw` rows, shared by both rulers. */
export function formatModuleTable(rows: readonly { module: string; counts: ModuleCounts }[], passLabel: string): string[] {
  const out = [`module   total  out-of-scope  in-scope  ${passLabel.padStart(6)}  % in-scope  % raw`];
  for (const { module, counts } of rows) {
    out.push(`${module.padEnd(7)} ${String(counts.total).padStart(6)}  ${String(counts.outOfScope).padStart(12)}  ${String(counts.inScope).padStart(8)}  ${String(counts.passing).padStart(6)}  ${(percent(counts.passing, counts.inScope) + "%").padStart(10)}  ${percent(counts.rawPassing ?? counts.passing, counts.total)}%`);
  }
  return out;
}
