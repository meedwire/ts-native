/**
 * What a `"use raw"` module declares, read by a module that is not raw, and the other way around.
 *
 * In a raw module a number is a machine word, in every other one it is a `Value` with a tag, and a top-level variable is one place in
 * memory: `export const WAIT = -21` of a raw module, read outside, would be taken for a `Value` that nobody made. An integer constant
 * is the same number in both, so on the other side it is put where its name was. Anything else has no meaning there and does not
 * compile: the function that reads it has to be on the side of the variable, and what crosses is an argument of `abi.c`. A call to a
 * function of the other side does not compile either: its arguments and what it gives would be read as what they are not.
 */
import type { IRNode, TopLevelStmt } from "../ir/nodes.ts";

/** The integer a module writes once, or nothing: a variable, an address, a function. */
function numberOf(node: IRNode, known: ReadonlyMap<string, number | undefined>): number | undefined {
  if (node.kind === "Literal") return Number.isSafeInteger(node.value) ? node.value : undefined;
  if (node.kind === "Identifier") return known.get(node.name);
  if (node.kind === "Unary" && node.op === "neg") {
    const of = numberOf(node.operand, known);
    return of === undefined || of === 0 ? undefined : -of;
  }
  if (node.kind !== "Binary") return undefined;
  const left = numberOf(node.left, known), right = numberOf(node.right, known);
  if (left === undefined || right === undefined) return undefined;
  const made = node.op === "add" ? left + right : node.op === "sub" ? left - right : node.op === "mul" ? left * right : undefined;
  return made !== undefined && Number.isSafeInteger(made) ? made : undefined;
}

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** The variables that something writes after their declaration. */
function writtenNames(value: unknown, out: Set<string>): void {
  if (Array.isArray(value)) { for (const item of value) writtenNames(item, out); return; }
  if (!record(value)) return;
  if (value.kind === "Assignment" || value.kind === "PrefixIncDec" || value.kind === "PostfixIncDec") {
    if (record(value.target) && value.target.kind === "Identifier" && typeof value.target.name === "string") out.add(value.target.name);
  }
  for (const key in value) if (key !== "loc") writtenNames(value[key], out);
}

const placeOf = (loc: unknown): string =>
  record(loc) && typeof loc.line === "number" && typeof loc.column === "number" ? ` em ${loc.file ?? "?"}:${loc.line}:${loc.column + 1}` : "";

/** RAW: the side that reads. `held`: the variables of the other one, with their number when they have one. `called`: its functions. The parts that do not change are the same objects. */
function across(value: unknown, held: ReadonlyMap<string, number | undefined>, called: ReadonlySet<string>, raw: boolean): unknown {
  if (Array.isArray(value)) {
    let out: unknown[] | undefined;
    value.forEach((item, i) => {
      const next = across(item, held, called, raw);
      if (next !== item) (out ??= value.slice())[i] = next;
    });
    return out ?? value;
  }
  if (!record(value) || (!raw && value.rawLane === true)) return value;
  if (value.kind === "Identifier" && typeof value.name === "string" && held.has(value.name)) {
    const number = held.get(value.name), loc = value.loc;
    if (number !== undefined) return { kind: "Literal", value: number, loc };
    const at = placeOf(loc);
    throw new Error(raw
      ? `[lower] '${value.name}' é uma variável de um módulo comum: dentro de um módulo "use raw" só se lê de fora uma constante inteira; o resto entra como argumento de uma função de abi.c${at}`
      : `[lower] '${value.name}' é uma variável de um módulo "use raw", onde um número é uma palavra de máquina: fora dele só se lê uma constante inteira${at}`);
  }
  if (value.kind === "Call" && record(value.callee) && value.callee.kind === "Identifier" && typeof value.callee.name === "string" && called.has(value.callee.name)) {
    const at = placeOf(value.loc ?? value.callee.loc);
    throw new Error(raw
      ? `[lower] '${value.callee.name}' é uma função de um módulo comum, chamada de dentro de um módulo "use raw", onde um número é uma palavra de máquina: ponha as duas do mesmo lado${at}`
      : `[lower] '${value.callee.name}' é uma função de um módulo "use raw", onde um número é uma palavra de máquina: fora dele ela só se chama pelo endereço, como função de abi.c${at}`);
  }
  let out: Record<string, unknown> | undefined;
  for (const key in value) {
    if (key === "loc") continue;
    const next = across(value[key], held, called, raw);
    if (next !== value[key]) (out ??= { ...value })[key] = next;
  }
  return out ?? value;
}

export function rawModuleNamesPass(statements: TopLevelStmt[]): TopLevelStmt[] {
  if (!statements.some((stmt) => stmt.rawLane === true)) return statements;
  const written = new Set<string>(), known = new Map<string, number | undefined>(), ofRaw = new Map<string, number | undefined>(), ofOthers = new Map<string, number | undefined>();
  writtenNames(statements, written);
  const rawFunctions = new Set<string>(), otherFunctions = new Set<string>();
  for (const stmt of statements) {
    // One of `abi.c` is reached by its address.
    if (stmt.kind === "function" && stmt.name !== undefined && stmt.rawAbi === undefined) (stmt.rawLane === true ? rawFunctions : otherFunctions).add(stmt.name);
    // What a call gives (a library, a function of it) is not a word: the pass of `native:ffi` reads it.
    if (stmt.kind !== "decl" || stmt.initializer.kind === "Call") continue;
    const number = written.has(stmt.name) ? undefined : numberOf(stmt.initializer, known);
    known.set(stmt.name, number);
    (stmt.rawLane === true ? ofRaw : ofOthers).set(stmt.name, number);
  }
  return statements.map((stmt) => across(stmt, stmt.rawLane === true ? ofOthers : ofRaw, stmt.rawLane === true ? otherFunctions : rawFunctions, stmt.rawLane === true) as TopLevelStmt);
}
