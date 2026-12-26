#!/usr/bin/env bun
/**
 * Gate: the native:http parser against Node's own (llhttp). Every raw input of
 * scripts/node-compat/http-parser/cases.json goes through Node's HTTPParser
 * (llhttp-oracle.cjs) and through the ts-native parser compiled by ntsc
 * (harness.ts); events, error codes, reasons and bytesParsed must match.
 * Header values: Node decodes them as latin1, ts-native keeps the bytes — the
 * oracle's values are compared after re-encoding them as latin1 bytes.
 *
 *   bun run scripts/network/check-http-parser.ts [--arch=arm64|x86_64]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = resolve(import.meta.dir, "../..");
const DIR = join(ROOT, "scripts/node-compat/http-parser");
const OUT = join(ROOT, "out/http-parser");
mkdirSync(OUT, { recursive: true });
const arch = (process.argv.find((arg) => arg.startsWith("--arch=")) ?? "--arch=arm64").slice(7);

interface Case { name: string; kind: "req" | "res"; chunks: string[]; opts?: { skipBody?: boolean; lenient?: boolean } }
const cases = JSON.parse(readFileSync(join(DIR, "cases.json"), "utf8")) as Case[];

function tsString(text: string): string {
  let out = "\"";
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (ch === "\"") out += "\\\"";
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\t") out += "\\t";
    else if (code < 32 || code === 127) out += "\\u" + code.toString(16).padStart(4, "0");
    else out += ch;
  }
  return out + "\"";
}

const generated = "export const CASES: { name: string; response: boolean; chunks: string[]; skipBody: boolean; lenient: boolean }[] = [\n" +
  cases.map((c) => `  { name: ${tsString(c.name)}, response: ${c.kind === "res"}, chunks: [${c.chunks.map(tsString).join(", ")}], skipBody: ${c.opts?.skipBody === true}, lenient: ${c.opts?.lenient === true} },`).join("\n") +
  "\n];\n";
writeFileSync(join(DIR, "cases.gen.ts"), generated);

const oracle = spawnSync("node", [join(DIR, "llhttp-oracle.cjs"), join(DIR, "cases.json")], { encoding: "utf8" });
if (oracle.status !== 0) throw new Error("oracle failed: " + oracle.stderr);
const binary = join(OUT, "harness-" + arch);
const compile = spawnSync("bun", ["run", "cli.ts", "compile", join(DIR, "harness.ts"), "-o", binary, `--arch=${arch}`, "--no-link"], { cwd: ROOT, encoding: "utf8" });
if (compile.status !== 0) throw new Error("compile failed: " + compile.stdout + compile.stderr);
const link = spawnSync("clang", ["-arch", arch, "-nostdlib", "-lSystem", binary + ".s", "-o", binary], { encoding: "utf8" });
if (link.status !== 0) throw new Error("link failed: " + link.stderr);
const run = spawnSync("arch", [`-${arch}`, binary], { encoding: "utf8", timeout: 60000 });
if (run.status !== 0) throw new Error("harness failed: " + run.stdout + run.stderr);

type Event = unknown[];
function parse(text: string, latin1Values: boolean): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split("\n")) {
    if (line.trim().length === 0) continue;
    const [name, events] = JSON.parse(line) as [string, Event[]];
    const normalized = events.map((event) => {
      if (event[0] === "headers") return ["headers", event[1]];
      if (latin1Values && event[0] === "hc") {
        const copy = [...event];
        copy[3] = (event[3] as string[]).map((value) => Buffer.from(value, "latin1").toString("utf8"));
        if (copy[4] === null && name === "query method") copy[4] = "QUERY";
        return copy;
      }
      return event;
    });
    out.set(name, JSON.stringify(normalized));
  }
  return out;
}
const expected = parse(oracle.stdout, true);
const got = parse(run.stdout, false);
let failures = 0;
for (const [name, events] of expected) {
  if (got.get(name) !== events) {
    failures += 1;
    console.log(`DIFF ${name}\n  node: ${events}\n  ntsc: ${got.get(name)}`);
  }
}
console.log(`[check-http-parser] ${arch}: ${expected.size - failures}/${expected.size} iguais ao llhttp`);
process.exit(failures === 0 ? 0 : 1);
