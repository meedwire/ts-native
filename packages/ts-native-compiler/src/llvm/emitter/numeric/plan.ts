/**
 * Chooses the functions of a program that run on raw numbers and gives the emitter what to print for them.
 *
 * See `../README.md` for maintenance contracts and parity rules.
 * A function is in the lane whole or not at all; the general version stays for calls the entry cannot accept.
 */
import type { IRFunctionDeclaration, IRNode, TopLevelStmt } from "../../../ir/nodes.ts";
import type { F64FunctionAbi } from "../f64-abi.ts";
import { analyze } from "./analysis.ts";
import { foreignValues, type ForeignValues } from "./foreign-values.ts";
import type { Machine, RegisterFile, Symbols } from "./machine.ts";
import { buildFunction, constantOf, Refusal, resultOf, type ModuleMeaning } from "./build.ts";
import { isIntegerVariable, lower, type Code } from "./code.ts";
import { allocate } from "./registers.ts";
import { calleesOf, inlineCalls, isPublished, linkVariables, visitStatements, type ModuleVariable, type NumericFunction, type Outside, type ValueType } from "./tree.ts";

export interface NumericProgram {
  readonly functions: readonly IRFunctionDeclaration[];
  readonly main: readonly TopLevelStmt[];
  /** The function has a symbol of its own that nothing outside the program names. */
  readonly isPrivate: (name: string) => boolean;
  /** Its convention, when some of its numbers travel as doubles. */
  readonly abi: (name: string) => F64FunctionAbi | undefined;
  /** An address of the system may be wider than an entry accepts: marked in its high byte (Android), or of 48 bits (Linux on arm64). Only a general version reads it. */
  readonly wideAddresses: boolean;
}

export interface PlannedFunction {
  readonly fn: NumericFunction;
  readonly code: Code;
  /** Module variables that its entry checks: read by it, or by what it calls in the lane. */
  readonly guarded: readonly string[];
}
export interface NumericPlan {
  readonly functions: readonly PlannedFunction[];
  /** Module variables the lane reads without checking. */
  readonly published: readonly ModuleVariable[];
  /** In the lane, and no general version calls them: they need none of their own. */
  readonly internal: ReadonlySet<string>;
  /** Called from general code, but only with what the entry accepts: no general version either. */
  readonly machineOnly: ReadonlySet<string>;
  readonly reasons: ReadonlyMap<string, string>;
}

/** Every string in the IR below `value`: a name that appears in none of them is not mentioned. */
function stringsIn(value: unknown, found: (text: string) => void): void {
  if (typeof value === "string") { found(value); return; }
  if (Array.isArray(value)) { for (const item of value) stringsIn(item, found); return; }
  if (value === null || typeof value !== "object") return;
  for (const [key, inner] of Object.entries(value)) if (key !== "loc") stringsIn(inner, found);
}

/** Its general version takes Values in the order of its parameters and nothing else. */
function isCallable(fn: IRFunctionDeclaration): boolean {
  return fn.rawAbi === undefined && fn.rawLane !== true && fn.isAsync !== true && fn.bindsThis !== true && fn.restIndex === undefined;
}

function isCandidate(fn: IRFunctionDeclaration, isPrivate: (name: string) => boolean): boolean {
  return (isPrivate(fn.name) || fn.name.startsWith("__ntsc_")) && !fn.name.startsWith("ntsc_") && fn.ffi === undefined &&
    fn.rawAbi === undefined && isCallable(fn) && fn.returnType !== undefined;
}

/** What the program says about its module variables. */
class Modules {
  private readonly declarations = new Map<string, Extract<TopLevelStmt, { kind: "decl" }>>();
  private readonly mutated = new Set<string>();
  private readonly repeated = new Set<string>();
  private readonly known = new Map<string, ModuleMeaning | null>();

  constructor(program: NumericProgram, private readonly functions: ReadonlyMap<string, IRFunctionDeclaration>, private readonly foreign: ForeignValues) {
    for (const s of program.main) {
      if (s.kind !== "decl" || s.rawLane === true) continue;
      if (this.declarations.has(s.name)) this.repeated.add(s.name);
      this.declarations.set(s.name, s);
    }
    this.scan(program.main);
    for (const fn of program.functions) this.scan(fn.body);
  }

  private scan(value: unknown): void {
    if (Array.isArray(value)) { for (const item of value) this.scan(item); return; }
    if (value === null || typeof value !== "object") return;
    if ("target" in value) { const { target } = value; if (target !== null && typeof target === "object" && "kind" in target && target.kind === "Identifier" && "name" in target && typeof target.name === "string") this.mutated.add(target.name); }
    if ("variable" in value && typeof value.variable === "string") this.mutated.add(value.variable);
    for (const [key, inner] of Object.entries(value)) if (key !== "loc") this.scan(inner);
  }

  readonly meaning = (name: string): ModuleMeaning | null => {
    const known = this.known.get(name);
    if (known !== undefined) return known;
    this.known.set(name, null);
    const declaration = this.declarations.get(name), meaning = declaration && !this.repeated.has(name) ? this.read(declaration) : null;
    this.known.set(name, meaning);
    return meaning;
  };

  private read({ name, initializer, numberTyped, booleanTyped }: Extract<TopLevelStmt, { kind: "decl" }>): ModuleMeaning {
    const constant = !this.mutated.has(name), value = constantOf(initializer, this.meaning);
    if (constant && value !== null) return { kind: "constant", value };
    if (constant && initializer.kind === "ArrayLiteral") return { kind: "variable", variable: { name, type: "array", mode: "value", constant }, writable: false };
    if (constant && initializer.kind === "StringLiteral") return { kind: "variable", variable: { name, type: "string", mode: "value", constant }, writable: false };
    if (constant && this.isInteger(initializer)) return { kind: "variable", variable: { name, type: "number", mode: "raw", constant }, writable: false };
    // What it holds later is only known from its declared type, unless it is from C (see `foreign-values.ts`); where it may be, the entries check it.
    const type = this.foreign.inVariable(name) ? "value" : numberTyped ? "number" : booleanTyped ? "boolean" : "value";
    return { kind: "variable", variable: { name, type, mode: "value", constant, ...(type === "number" && this.foreign.mayBeIn(name) ? { guarded: true } : {}) }, writable: !constant };
  }
  /** A foreign function of an integer, or a function that only returns the result of one. */
  private returnsInteger(name: string): boolean {
    const fn = this.functions.get(name);
    if (fn === undefined || fn.ffi !== undefined) return fn?.ffi?.returnType.kind === "integer";
    const only = fn.body.length === 1 ? fn.body[0] : undefined;
    return only?.kind === "return" && only.value?.kind === "Call" && only.value.callee.kind === "Identifier" && only.value.callee.name !== name &&
      this.functions.get(only.value.callee.name)?.ffi?.returnType.kind === "integer";
  }
  /** Signs that it holds an integer; the published copy is checked. */
  private isInteger(node: IRNode): boolean {
    switch (node.kind) {
      case "Literal": return typeof node.value === "number" && Number.isInteger(node.value);
      case "Identifier": { const m = this.meaning(node.name); return m !== null && (m.kind === "constant" ? Number.isInteger(m.value) : m.variable.mode === "raw"); }
      case "Call": return node.callee.kind === "Identifier" && this.returnsInteger(node.callee.name);
      case "Binary": switch (node.op) {
        case "band": case "bor": case "bxor": case "shl": case "shr": case "ushr": return true;
        case "add": case "sub": case "mul": return this.isInteger(node.left) && this.isInteger(node.right);
        default: return false;
      }
      default: return false;
    }
  }
}

/** What a foreign function gives as a number, and only as that. */
const NUMBERS_OF_C: ReadonlySet<string> = new Set(["integer", "f32", "f64"]);

class Planner {
  private readonly byName: ReadonlyMap<string, IRFunctionDeclaration>;
  private readonly modules: Modules;
  private readonly foreign: ForeignValues;
  private readonly candidates = new Map<string, IRFunctionDeclaration>();
  private readonly reasons = new Map<string, string>();
  /** Candidate names mentioned by each function, and by the program's entry. */
  private readonly mentions = new Map<string, ReadonlySet<string>>();
  private readonly byMain: ReadonlySet<string>;
  private readonly reached = new Map<string, ReadonlySet<string>>();

  constructor(private readonly program: NumericProgram, private readonly registers: RegisterFile) {
    this.byName = new Map(program.functions.map((fn) => [fn.name, fn]));
    this.foreign = foreignValues(program.functions, program.main, program.isPrivate);
    this.modules = new Modules(program, this.byName, this.foreign);
    for (const fn of program.functions) if (isCandidate(fn, program.isPrivate)) this.candidates.set(fn.name, fn);
    this.byMain = this.mentionsIn(program.main);
  }

  private mentionsIn(value: unknown): ReadonlySet<string> {
    const out = new Set<string>();
    stringsIn(value, (text) => { if (this.byName.has(text)) out.add(text); });
    return out;
  }
  private refuse(name: string, reason: string): void { this.candidates.delete(name); this.reasons.set(name, reason); }

  private readonly outside = (name: string): { fn: IRFunctionDeclaration; type: ValueType; callee: Outside } | null => {
    const fn = this.byName.get(name);
    if (fn === undefined || !isCallable(fn)) return null;
    const abi = this.program.abi(name);
    const type = abi?.returnsFp === true || (fn.ffi !== undefined && NUMBERS_OF_C.has(fn.ffi.returnType.kind)) ? "number" : fn.returnTypeSource === "checker" && !this.foreign.inResult(name) ? resultOf(fn) : "value";
    return { fn, type, callee: { name, params: fn.params.length, reals: abi?.fpParams ?? [], returnsReal: abi?.returnsFp === true } };
  };

  private build(): Map<string, NumericFunction> {
    const built = new Map<string, NumericFunction>(), context = { function: (name: string) => this.candidates.get(name), module: this.modules.meaning, outside: this.outside };
    let pending = [...this.candidates.values()];
    while (pending.length > 0) {
      const removed = new Set<string>();
      for (const fn of pending) {
        try { built.set(fn.name, buildFunction(fn, context)); } catch (error) {
          if (!(error instanceof Refusal)) throw error;
          built.delete(fn.name);
          this.refuse(fn.name, error.message);
          removed.add(fn.name);
        }
      }
      pending = removed.size === 0 ? [] : [...built.values()].filter((fn) => [...calleesOf(fn.body)].some((name) => removed.has(name))).map((fn) => this.candidates.get(fn.name)!);
    }
    return built;
  }

  private markExternal(built: ReadonlyMap<string, NumericFunction>): void {
    const mentioned = new Set(this.byMain);
    for (const fn of this.program.functions) if (!built.has(fn.name)) for (const name of this.mentionedBy(fn)) mentioned.add(name);
    // The emitter calls functions of the runtime by name, from assembly that is not in the IR.
    for (const fn of built.values()) fn.external = mentioned.has(fn.name) || !this.program.isPrivate(fn.name);
  }
  private mentionedBy(fn: IRFunctionDeclaration): ReadonlySet<string> {
    let names = this.mentions.get(fn.name);
    if (!names) { names = this.mentionsIn(fn.body); this.mentions.set(fn.name, names); }
    return names;
  }
  /** The function and those its general version names, directly or through another. */
  private reachedFrom(name: string): ReadonlySet<string> {
    const known = this.reached.get(name);
    if (known) return known;
    const out = new Set<string>([name]);
    for (const each of out) for (const next of this.mentionedBy(this.byName.get(each)!)) out.add(next);
    this.reached.set(name, out);
    return out;
  }
  /**
   * The guarded variables that `fn` reads, alone or through what it calls in the lane. The entry checks them, and nobody in the lane writes an address to one.
   * A function it calls outside could, after the check: then it is not for the lane.
   */
  private guardedIn(fn: NumericFunction, used: ReadonlyMap<string, NumericFunction>): readonly string[] {
    const seen = new Set<NumericFunction>([fn]), guarded = new Set<string>(), outside = new Set<string>();
    for (const each of seen) {
      visitStatements(each.body, { expression: (e) => {
        if (e.kind === "module" && e.module.guarded) guarded.add(e.module.name);
        else if (e.kind === "outside") outside.add(e.callee.name);
      } });
      for (const name of calleesOf(each.body)) seen.add(used.get(name)!);
    }
    const variables = [...guarded].sort();
    if (variables.length > 0) for (const name of outside) {
      const variable = this.foreign.giver(this.reachedFrom(name), variables);
      if (variable !== null) throw new Refusal(`${name} may put an address in ${variable}`);
    }
    return variables;
  }
  /**
   * Functions of the runtime that say, with the types of native:ffi, that no argument of theirs is something else than the entry accepts. One that reads a
   * published or guarded variable is not one of them: called before that variable is ready, or with an address in it, it runs its general version.
   */
  private machineOnly(built: ReadonlyMap<string, NumericFunction>): ReadonlySet<string> {
    const out = new Set<string>();
    if (this.program.wideAddresses) return out;
    const reads = new Set<string>();
    for (const fn of built.values()) visitStatements(fn.body, { expression: (e) => { if (e.kind === "module" && (isPublished(e.module) || e.module.guarded)) reads.add(fn.name); } });
    for (let size = -1; size !== reads.size;) {
      size = reads.size;
      for (const fn of built.values()) if (!reads.has(fn.name) && [...calleesOf(fn.body)].some((name) => reads.has(name))) reads.add(fn.name);
    }
    for (const fn of built.values()) {
      const declared = this.byName.get(fn.name)?.machineParams;
      if (!fn.external || !fn.name.startsWith("__ntsc_") || declared === undefined || declared.length > this.registers.generalArguments || reads.has(fn.name) || this.program.abi(fn.name) !== undefined) continue;
      if (fn.params.every((p, i) => p.type === "number" && (declared[i] === "word" || !p.integral))) out.add(fn.name);
    }
    return out;
  }
  /** Functions no general version calls, directly or through another general version. */
  private internal(built: ReadonlyMap<string, NumericFunction>, machineOnly: ReadonlySet<string>): ReadonlySet<string> {
    const internal = new Set(built.keys()), keep = (name: string): void => {
      if (machineOnly.has(name) || !internal.delete(name)) return;
      for (const other of this.mentionedBy(this.byName.get(name)!)) keep(other);
    };
    for (const fn of built.values()) if (fn.external) keep(fn.name);
    return internal;
  }

  run(): NumericPlan {
    for (;;) {
      const built = this.build();
      this.markExternal(built);
      inlineCalls(built);
      const used = new Map<string, NumericFunction>(), visit = (fn: NumericFunction): void => {
        if (used.has(fn.name)) return;
        used.set(fn.name, fn);
        for (const name of calleesOf(fn.body)) visit(built.get(name)!);
      };
      for (const fn of built.values()) if (fn.external) visit(fn);
      for (const fn of used.values()) linkVariables(fn);
      const guarded = new Map<string, readonly string[]>(), refused = new Map<string, string>();
      for (const fn of used.values()) if (fn.external) {
        try { guarded.set(fn.name, this.guardedIn(fn, used)); } catch (error) {
          if (!(error instanceof Refusal)) throw error;
          refused.set(fn.name, error.message);
        }
      }
      if (refused.size > 0) { for (const [name, reason] of refused) this.refuse(name, reason); continue; }
      for (const name of analyze(used)) refused.set(name, "an index that is not an integer");
      const functions: PlannedFunction[] = [];
      let index = 0;
      for (const fn of used.values()) {
        const integers = fn.params.filter(isIntegerVariable).length;
        if (integers > this.registers.integerArguments || fn.params.length - integers > this.registers.floatArguments) refused.set(fn.name, "too many parameters");
        if (refused.has(fn.name)) continue;
        try { functions.push({ fn, guarded: guarded.get(fn.name) ?? [], code: lower(fn, used, `${index++}`) }); } catch (error) {
          if (!(error instanceof Refusal)) throw error;
          refused.set(fn.name, error.message);
        }
      }
      if (refused.size > 0) { for (const [name, reason] of refused) this.refuse(name, reason); continue; }
      const published = new Map<string, ModuleVariable>();
      for (const fn of used.values()) visitStatements(fn.body, {
        expression: (e) => { if (e.kind === "module" && isPublished(e.module)) published.set(e.module.name, e.module); },
      });
      const machineOnly = this.machineOnly(built);
      return { functions, published: [...published.values()], internal: this.internal(built, machineOnly), machineOnly, reasons: this.reasons };
    }
  }
}

export function planNumericLane(program: NumericProgram, machine: Machine): NumericPlan { return new Planner(program, machine.registers).run(); }

export interface NumericNames {
  readonly symbols: Symbols;
  readonly ready: string;
  readonly slot: (name: string) => string;
  readonly raw: (name: string) => string;
  /** Finished symbol of the version that takes any Value. */
  readonly general: (name: string) => string;
  readonly abi: (name: string) => F64FunctionAbi | undefined;
  /** Whether threads run a copy of the program. */
  readonly copied: boolean;
}
export type EmittedFunction = { readonly symbol: string; readonly lines: readonly string[] };

/** The function of `Machine.emitWords`, among those of the lane. */
const WORDS = "_words";

export function laneSymbol(name: string): string { return `__ntsc_num_${name}`; }
/** The function of `Machine.emitAbsent`. */
export const ABSENT = "__ntsc_num_absent";
export function publishSymbol(name: string): string { return `__ntsc_num_publish_${name}`; }

/** Bodies, entries and publishing functions; `symbol` is still to be spelled for the object format. */
export function emitNumericLane(plan: NumericPlan, names: NumericNames, entrySymbol: (name: string) => string, machine: Machine): EmittedFunction[] {
  const floats = new Map(plan.functions.map(({ fn }) => [fn.name, fn.params.map((p) => !isIntegerVariable(p))])), out: EmittedFunction[] = [];
  const published = plan.published.length > 0 ? { label: names.ready, count: plan.published.length } : null, none = { published: null, guarded: [] };
  plan.functions.forEach(({ fn, code, guarded }, i) => {
    out.push({ symbol: laneSymbol(fn.name), lines: machine.emitFunction(`${i}`, allocate(code, floats, machine.registers), names.symbols) });
    if (fn.external) out.push({ symbol: entrySymbol(fn.name), lines: plan.machineOnly.has(fn.name)
      ? machine.emitEntry(fn, `${i}`, names.symbols.function(fn.name), { kind: "words", label: names.symbols.function(WORDS) }, undefined, none, names.symbols)
      : machine.emitEntry(fn, `${i}`, names.symbols.function(fn.name), { kind: "general", label: names.general(fn.name) }, names.abi(fn.name), { published, guarded: guarded.map(names.slot) }, names.symbols) });
  });
  const most = Math.max(0, ...plan.functions.map(({ fn }) => (plan.machineOnly.has(fn.name) ? fn.params.length : 0)));
  if (most > 0) out.push({ symbol: laneSymbol(WORDS), lines: machine.emitWords(most) });
  plan.published.forEach((variable, i) => {
    out.push({ symbol: publishSymbol(variable.name), lines: machine.emitPublish(variable, names.slot(variable.name), variable.mode === "raw" ? names.raw(variable.name) : null, names.ready, `p${i}`, names.symbols) });
  });
  if (names.copied && plan.published.length > 0) out.push({ symbol: ABSENT, lines: machine.emitAbsent(names.ready, names.symbols) });
  return out;
}
