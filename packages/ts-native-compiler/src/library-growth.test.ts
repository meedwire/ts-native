// The cost of a function of the library has to grow as its input does. Each case of fixtures/labs/library-growth/ is compiled, run with N and
// with 4N, and its processor time compared: linear is about 4, n log n about 5, quadratic 16 or more. A new case that grows wrong fails here,
// and so does one of KNOWN that no longer does: take it out of the list.
//
//   bun run test library-growth            (needs macOS on arm64; some 4 minutes)
//   LIBRARY_GROWTH_ONLY=regexp bun run test library-growth      only the cases with this in their name
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = resolve(import.meta.dir, "../../..");
/** Above this ratio between 4N and N a case is bad. Wide of 4 and of 5: the machine is busy and a collection comes in steps. */
const LIMIT = 9;
/** A 4N that does not take this long (microseconds) says nothing. */
const MEASURABLE = 4000;

const PROGRAMS = ["strings", "collections", "encoding", "streams"] as const;

const PROPERTIES = "the properties of an object are searched one by one (set_property/get_property, llvm/emitter/runtime-core.ts)";
const MOVES = "moves all the items at each operation (array/runtime/index.ts)";

/** The cases that grow wrong today, each with why. */
const KNOWN: Record<string, string> = {
  "string.index-accented-jumping": "a place of a text that is not ASCII is found by walking from the last one (__ntsc_string_seek)",
  "string.lines-by-consuming": "slice copies what is left of the text",
  "array.splice-remove-one-by-one": MOVES,
  "array.shift-drain": MOVES,
  "array.unshift-one-by-one": MOVES,
  "object.fromEntries": PROPERTIES,
  "object.spread-wide": PROPERTIES,
  "json.stringify-wide-object": PROPERTIES,
  "json.parse-wide-object": PROPERTIES,
  "querystring.parse-many": PROPERTIES,
  "crypto.cipher-many-updates": "each update seals again everything received so far (crypto/runtime/cipher.ts)",
};

const directory = mkdtempSync(join(tmpdir(), "ntsc-growth-"));
afterAll(() => rmSync(directory, { recursive: true, force: true }));

type Measure = { n: number; small: number; large: number };

function measure(program: string, name: string, n?: number): Measure | string {
  const ran = spawnSync(program, n === undefined ? [name] : [name, String(n)], { encoding: "utf8", timeout: 120000 });
  const found = /^case \S+ (\d+) (\d+) (\d+) /m.exec(ran.stdout ?? "");
  if (ran.status !== 0 || found === null) return `did not finish (status ${ran.status}, signal ${ran.signal}) ${(ran.stderr ?? "").slice(-300)}`;
  return { n: Number(found[1]), small: Number(found[2]), large: Number(found[3]) };
}

type Verdict = { kind: "linear" | "bad" | "unmeasured" | "broken"; line: string };

function judge(program: string, name: string): Verdict {
  const first = measure(program, name);
  // A case that falls is never what is expected, not even of one of KNOWN.
  if (typeof first === "string") return { kind: "broken", line: `${name} | ${first}` };
  let ratio = first.large / Math.max(first.small, 1);
  let line = `${name} | ${first.n} | ${(first.small / 1000).toFixed(1)} | ${(first.large / 1000).toFixed(1)} | ${ratio.toFixed(1)}`;
  if (first.large < MEASURABLE) return { kind: "unmeasured", line };
  // What is not what is expected (a collection that falls in one size only looks like growth, or hides it) is asked again, with the next
  // pair of sizes: a new case is bad when both say so, and one of KNOWN is no longer bad when neither does.
  const known = KNOWN[name] !== undefined;
  if (ratio > LIMIT !== known && first.large < (known ? 600000 : 150000)) {
    const next = measure(program, name, first.n * 4);
    if (typeof next === "string") return { kind: "broken", line: `${line} | ${next}` };
    const again = next.large / Math.max(next.small, 1);
    line += ` | 4N->16N ${(next.large / 1000).toFixed(1)} ms, ${again.toFixed(1)}`;
    ratio = known ? Math.max(ratio, again) : Math.min(ratio, again);
  }
  return { kind: ratio > LIMIT ? "bad" : "linear", line };
}

// The processor time comes from getrusage and the programs are made for this architecture.
const here = process.platform === "darwin" && process.arch === "arm64";
for (const source of PROGRAMS) {
  test.skipIf(!here)(`the library grows with its input: ${source} (needs macOS on arm64)`, () => {
    const program = join(directory, source);
    const compiled = spawnSync("bun", ["packages/ts-native-compiler/src/cli.ts", "compile", `fixtures/labs/library-growth/${source}.ts`, "--arch=arm64", "-O2", "-o", program], { cwd: ROOT, encoding: "utf8" });
    expect(compiled.status, compiled.stdout + compiled.stderr).toBe(0);
    const names = spawnSync(program, [], { encoding: "utf8" }).stdout.split("\n").filter((name) => name !== "");
    expect(names.length).toBeGreaterThan(0);
    const only = process.env.LIBRARY_GROWTH_ONLY;
    const wrong: string[] = [];
    for (const name of names) {
      if (only !== undefined && !only.split(",").some((part) => name.includes(part))) continue;
      const verdict = judge(program, name);
      console.log(`${verdict.kind} | ${verdict.line}`);
      if (verdict.kind === "bad" && KNOWN[name] === undefined) wrong.push(`grows more than its input: ${verdict.line}`);
      if (verdict.kind === "linear" && KNOWN[name] !== undefined) wrong.push(`is no longer bad, take it out of KNOWN: ${verdict.line}`);
      if (verdict.kind === "broken") wrong.push(`did not finish: ${verdict.line}`);
      if (verdict.kind === "unmeasured") wrong.push(`too fast to say, raise the size of the case: ${verdict.line}`);
    }
    expect(wrong).toEqual([]);
  }, 900000);
}
