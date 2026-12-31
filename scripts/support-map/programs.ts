/**
 * Asks the compiler about each piece of `javascript.ts`: refused before running, or compiled and showing what Bun shows, or something else.
 * All that is accepted runs in a few programs, so asking about everything does not cost a program for each piece.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compileToAssembly, createCompilerSession, type CompilerSession } from "../../packages/ts-native-compiler/src/index.ts";
import type { Group, Piece } from "./javascript.ts";

export interface Answer { state: "yes" | "refused" | "different"; why: string }
const ROOT = join(import.meta.dir, "../.."), PARTS = 4;
const IMPORTED: Record<string, string> = { Map: "map", Set: "set", Date: "date", JSON: "json" };
const importsOf = (code: string): string => ["import { console } from 'native:console'; import 'native:string';", /\b(set|clear)(Interval|Timeout|Immediate)\b/.test(code) ? "import { setTimeout, setInterval, clearInterval } from 'native:timers';" : "", ...Object.entries(IMPORTED).filter(([name]) => new RegExp(`\\b${name}\\b`).test(code)).map(([name, from]) => `import { ${name} } from 'native:${from}';`)].join(" ");
const SHOW = "let at = 0; function show(text: string): void { console.log(`${at}:${text}`); }";

/** One line for each piece, after the first two: the line of an error says whose it is. */
function together(pieces: readonly Piece[], native: boolean): string {
  const all = pieces.map((one) => one.code).join("\n");
  const body = pieces.map((one, i) => `${/\bawait\b/.test(one.code) ? "async function" : "function"} piece${i}()${/\bawait\b/.test(one.code) ? ": Promise<void>" : ": void"} { ${one.code} }`);
  const calls = pieces.map((one, i) => `at = ${i}; try { ${/\bawait\b/.test(one.code) ? "await " : ""}piece${i}(); } catch (e) { show(e instanceof Error ? "threw " + e.message : "threw"); }`);
  return [native ? importsOf(all) : "", SHOW, ...body, "async function main(): Promise<void> {", ...calls, "}", "void main();", ""].join("\n");
}
const alone = (piece: Piece, native: boolean): string => `${native ? importsOf(piece.code) : ""}\n${SHOW}\n${native ? piece.code : piece.code.replaceAll("native:", "node:")}\n`;
const words = (text: string): string => text.replace(/^\[compile\] /, "").replace(/^\[\w+\] /, "").replace(/ at \/\S+$/, "").replace(/^TS\d+: /, "").replace(/^\/\S+?:\d+:\d+:?\s*(- )?(error )?(TS\d+: )?/, "").split("\n")[0]!.trim();

async function run(command: string[]): Promise<string> {
  const ran = Bun.spawn(command, { cwd: ROOT, stdout: "pipe", stderr: "pipe", timeout: 300_000 });
  const [out, wrong] = await Promise.all([new Response(ran.stdout).text(), new Response(ran.stderr).text()]);
  await ran.exited;
  return `${out}${ran.exitCode === 0 ? "" : `\nended with ${ran.signalCode ?? ran.exitCode}: ${wrong.slice(0, 600)}`}`;
}
const lineOf = (text: string): number => Number(/\.ts:(\d+):\d+/.exec(text)?.[1] ?? 0);

/** What the compiler says from inside of it, or what TypeScript says of a name that it does not find: neither tells a person what to write. */
export const isGeneric = (why: string): boolean =>
  /^ended with|Unresolved identifier|Unsupported (statement|expression)|\[object |^(TS\d+: )?(Property|Cannot|Expected|Argument|Module|Type|No overload|This|Object is) /.test(why);

/** The pieces that are refused before any code is made, and the ones that are not. */
export function askRefused(groups: readonly Group[], folder: string): { answers: Map<Piece, Answer>; asked: Piece[]; session: CompilerSession } {
  mkdirSync(folder, { recursive: true });
  const answers = new Map<Piece, Answer>(), session = createCompilerSession();
  let asked = groups.flatMap((one) => one.pieces).filter((one) => one.module === undefined);
  const file = join(folder, "all.ts");
  const refused = (texts: string[]): boolean => {
    const before = asked;
    for (const text of texts) {
      const piece = before[lineOf(text) - 3];
      if (piece !== undefined && !answers.has(piece)) answers.set(piece, { state: "refused", why: words(text) });
    }
    asked = before.filter((one) => !answers.has(one));
    return asked.length < before.length;
  };
  // An error may hide another one: until nothing more is refused.
  for (;;) {
    writeFileSync(file, together(asked, true));
    const { success, diagnostics } = compileToAssembly({ entry: file, diagnosticsOnly: true }, session), errors = diagnostics.filter((one) => one.severity === "error").map((one) => one.formatted);
    if (success) break;
    if (!refused(errors)) throw new Error(`no piece is at the line of the error:\n${errors.join("\n")}`);
  }
  return { answers, asked, session };
}

export async function askAll(groups: readonly Group[], folder: string): Promise<Map<Piece, Answer>> {
  const { answers, asked, session } = askRefused(groups, folder), pieces = groups.flatMap((one) => one.pieces);
  // What only the last steps refuse stops them at the first one, so it is asked in parts, side by side.
  const askPart = async (part: number, given: Piece[]): Promise<void> => {
    const file = join(folder, `part${part}.ts`), made = join(folder, `part${part}`);
    let asked = given;
    for (;;) {
      writeFileSync(file, together(asked, true));
      const told = await run(["bun", "cli.ts", "compile", file, "-o", made, "-O0"]);
      if (!told.includes("ended with")) break;
      const line = told.split("\n").find((one) => one.includes(`part${part}.ts:`)), piece = asked[lineOf(line ?? "") - 3];
      if (line === undefined || piece === undefined) throw new Error(told);
      answers.set(piece, { state: "refused", why: words(line) });
      asked = asked.filter((one) => one !== piece);
    }
    writeFileSync(join(folder, `part${part}.bun.ts`), together(asked, false));
    const shown = (text: string): string[] => { const out: string[] = asked.map(() => ""); let last = 0; for (const line of text.split("\n")) { const at = /^(\d+):/.exec(line); if (at !== null) last = Number(at[1]); if (out[last] !== undefined) out[last] += `${line}\n`; } return out.map((one) => one.trim()); };
    const wanted = shown(await run(["bun", join(folder, `part${part}.bun.ts`)])), found = shown(await run([made]));
    asked.forEach((one, i) => answers.set(one, wanted[i] === found[i] ? { state: "yes", why: "" } : { state: "different", why: `JavaScript: ${wanted[i]!.replace(/^\d+:/, "")}; compilado: ${found[i]!.replace(/^\d+:/, "")}` }));
  };
  await Promise.all(Array.from({ length: PARTS }, (_, part) => askPart(part, asked.filter((_, i) => i % PARTS === part))));
  for (const [i, piece] of pieces.filter((one) => one.module === true).entries()) {
    const own = join(folder, `module${i}.ts`), out = join(folder, `module${i}`), plain = join(folder, `module${i}.bun.ts`);
    writeFileSync(own, alone(piece, true));
    writeFileSync(plain, alone(piece, false));
    const { success, diagnostics } = compileToAssembly({ entry: own, diagnosticsOnly: true }, session), first = diagnostics.find((one) => one.severity === "error");
    if (!success) { answers.set(piece, { state: "refused", why: words(first?.formatted ?? "") }); continue; }
    const told = await run(["bun", "cli.ts", "compile", own, "-o", out, "-O0"]);
    if (told.includes("ended with")) { answers.set(piece, { state: "refused", why: words(told.split("\n").find((line) => line.includes(".ts:")) ?? told) }); continue; }
    const wants = await run(["bun", plain]), has = await run([out]);
    answers.set(piece, wants === has ? { state: "yes", why: "" } : { state: "different", why: `JavaScript: ${wants.trim()}; compilado: ${has.trim()}` });
  }
  return answers;
}
