/**
 * What the emitter needs to make a patch of a program that is running (`documentation/reference/HOT_RELOAD.md`).
 *
 * The files that may change while the program runs are its OPEN files. Nothing out of a function of theirs is written with
 * what the emitter found out about it: the next version may give another kind of value. What the patch is made against is a
 * `RunningProgram`: the names, the places and the facts of everything else, as the emission of the program left them.
 *
 * See `./README.md` for maintenance contracts and parity rules. It must not emit assembly, nor decide what changed.
 */
import type { ThreadIsolationOptions } from "@meedwire/ts-native-asm/thread-instance";
import type { IRFunctionDeclaration, TopLevelStmt } from "../../ir/nodes.ts";
import { forgetSlot, type EmitterContext } from "./context.ts";
import type { Reassigned } from "./reassigned.ts";

/** The names of the open files at the top level, as they are in the IR. */
export interface OpenNames {
  readonly functions: ReadonlySet<string>;
  readonly variables: ReadonlySet<string>;
}

export interface RunningProgram {
  /** Every function, without its body. */
  readonly functions: ReadonlyMap<string, IRFunctionDeclaration>;
  /** What each function is called in the `.s`. */
  readonly labels: ReadonlyMap<string, string>;
  /** The place of every variable of a module. */
  readonly variables: ReadonlyMap<string, string>;
  /** The first number that no label has. */
  readonly nextNumber: number;
  readonly functionValueCells: ReadonlyMap<string, string>;
  readonly returnTypes: EmitterContext["functionReturnTypes"];
  readonly variableTypes: EmitterContext["varTypes"];
  readonly shapes: EmitterContext["shapeHintBySlot"];
  readonly arrays: EmitterContext["arrayLiteralHintBySlot"];
  readonly valueReturnTypes: EmitterContext["functionValueReturnTypesBySlot"];
  readonly dynamicShapes: ReadonlySet<string>;
  readonly rawConstants: ReadonlyMap<string, number>;
  readonly receiverMembers: ReadonlySet<string>;
  readonly localClasses: EmitterContext["localClasses"];
  readonly passingConstructors: ReadonlyMap<string, number | null>;
  readonly reassigned: Reassigned;
}

export interface LiveEmission {
  readonly open: OpenNames;
  /** Set for a patch: the statements are only the ones that go in it. */
  readonly running?: RunningProgram;
  /** Called at the end, with what the next patch is made against. */
  readonly emitted: (program: RunningProgram) => void;
  /** Gets the assembly of a program with threads without their copy, and gives what is assembled. */
  readonly threads: (assembly: string, isolation: ThreadIsolationOptions) => string;
}

const header = (fn: IRFunctionDeclaration): IRFunctionDeclaration => ({ ...fn, body: [] });

/** The statements of a patch and, after them, the functions of the running program that it may call. */
export function withRunningFunctions(statements: TopLevelStmt[], running: RunningProgram): TopLevelStmt[] {
  const own = new Set(statements.flatMap((stmt) => stmt.kind === "function" ? [stmt.name] : []));
  return [...statements, ...[...running.functions.values()].filter((fn) => !own.has(fn.name))];
}

/** A map that keeps nothing of the open functions: what a call says about its callee is of this version of the caller only. */
class HintsOfClosed<T> extends Map<string, T> {
  constructor(private readonly open: ReadonlySet<string>) { super(); }
  override set(name: string, value: T): this { return this.open.has(name) ? this : super.set(name, value); }
}

/** Before anything is emitted. */
export function openEmitter(ctx: EmitterContext, live: LiveEmission): void {
  const { running, open } = live;
  ctx.functionParamShapeHints = new HintsOfClosed(open.functions);
  ctx.functionParamValueTypeHints = new HintsOfClosed(open.functions);
  ctx.functionEnvShapeHints = new HintsOfClosed(open.functions);
  if (running !== undefined) {
    for (const [name, slot] of running.variables) ctx.scope.set(name, slot);
    for (const name of running.functions.keys()) ctx.functionReturnTypes.delete(name);
    for (const [name, type] of running.returnTypes) ctx.functionReturnTypes.set(name, type);
    for (const [slot, type] of running.variableTypes) ctx.varTypes.set(slot, type);
    for (const [slot, shape] of running.shapes) ctx.shapeHintBySlot.set(slot, shape);
    for (const [slot, array] of running.arrays) ctx.arrayLiteralHintBySlot.set(slot, array);
    for (const [slot, type] of running.valueReturnTypes) ctx.functionValueReturnTypesBySlot.set(slot, type);
    for (const slot of running.dynamicShapes) ctx.dynamicShapeSlots.add(slot);
    for (const [slot, value] of running.rawConstants) ctx.rawConstantBySlot.set(slot, value);
    for (const [name, cell] of running.functionValueCells) ctx.functionValueCells.set(name, cell);
    ctx.varBssIndex = ctx.labelCounter = ctx.ifLabelCounter = running.nextNumber;
    ctx.reassigned = joinReassigned(running.reassigned, ctx.reassigned);
  }
  for (const name of open.functions) ctx.functionReturnTypes.delete(name);
}

function joinReassigned(a: Reassigned, b: Reassigned): Reassigned {
  return {
    byFunction: new Map([...a.byFunction, ...b.byFunction]),
    topLevel: new Set([...a.topLevel, ...b.topLevel]),
    properties: new Set([...a.properties, ...b.properties]),
    anyProperty: a.anyProperty || b.anyProperty,
  };
}

/** After the statements of the modules, before the functions: what is known of an open variable is of this version only. */
export function forgetOpenVariables(ctx: EmitterContext, open: OpenNames): void {
  for (const name of open.variables) {
    const slot = ctx.scope.get(name);
    if (slot !== undefined) forgetSlot(ctx, slot);
  }
}

const isModuleSlot = (ctx: EmitterContext, slot: string): boolean => !slot.startsWith(ctx.FRAME_PREFIX);

/** After the last function: the program as the next patch finds it. */
export function runningProgram(ctx: EmitterContext, before: RunningProgram | undefined): RunningProgram {
  const functions = new Map(before?.functions), variables = new Map(before?.variables);
  for (const fn of ctx.functionDecls) functions.set(fn.name, header(fn));
  for (const stmt of ctx.mainStmts) {
    if (stmt.kind !== "decl") continue;
    const slot = ctx.scope.get(stmt.name);
    if (slot !== undefined && isModuleSlot(ctx, slot)) variables.set(stmt.name, slot);
  }
  const ofModules = <T>(facts: ReadonlyMap<string, T>): Map<string, T> => new Map([...facts].filter(([slot]) => isModuleSlot(ctx, slot)));
  return {
    functions, labels: new Map([...functions.keys()].map((name) => [name, ctx.asm.spellSymbol(ctx.generalSymbol(name))])), variables, nextNumber: Math.max(ctx.varBssIndex, ctx.labelCounter, ctx.ifLabelCounter),
    functionValueCells: new Map(ctx.functionValueCells),
    returnTypes: new Map(ctx.functionReturnTypes),
    variableTypes: ofModules(ctx.varTypes), shapes: ofModules(ctx.shapeHintBySlot), arrays: ofModules(ctx.arrayLiteralHintBySlot),
    valueReturnTypes: ofModules(ctx.functionValueReturnTypesBySlot),
    dynamicShapes: new Set([...ctx.dynamicShapeSlots].filter((slot) => isModuleSlot(ctx, slot))),
    rawConstants: new Map(ctx.rawConstantBySlot),
    receiverMembers: ctx.receiverMembers, localClasses: ctx.localClasses, passingConstructors: ctx.passingConstructors, reassigned: ctx.reassigned,
  };
}
