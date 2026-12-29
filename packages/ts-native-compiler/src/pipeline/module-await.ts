/**
 * `await` outside of every function (ES modules). The modules of a program run one after the other in one flat list of
 * statements. One that has such an `await`, and each one that imports it, directly or not, becomes a function instead:
 * async when the `await` is its own, called when the modules it waits for are done, in the order of the imports. The
 * others stay in the list, so they run while those wait, and a program without `await` there is what it was.
 */
import ts from "typescript";
import type { IRNode, TopLevelStmt } from "../ir/nodes.ts";
import { awaitsAt } from "../parser/using.ts";
import { importedSources } from "../runtime/module-p1.ts";
import { JSX_RUNTIME_PREFIX } from "./tsx.ts";

/** A module that does not run in the flat list. */
export interface WaitingModule {
  readonly index: number;
  /** It has an `await` of its own. */
  readonly awaits: boolean;
  /** The modules it imports that also wait. */
  readonly after: readonly WaitingModule[];
  /** The names that only get their value while it runs: a thread, which does not run it, would not have them. */
  readonly late: Set<string>;
}

/** Of a module, or of one of its statements. */
export function awaitsOutsideFunctions(code: ts.SourceFile | ts.Statement): boolean {
  const visit = (node: ts.Node): boolean => {
    if (ts.isFunctionLike(node)) return false;
    if (awaitsAt(node)) return true;
    return ts.forEachChild(node, visit) === true;
  };
  return visit(code);
}

/** By file name. `orderedSources`: each module after those it imports. */
export function waitingModules(program: ts.Program, orderedSources: readonly ts.SourceFile[]): ReadonlyMap<string, WaitingModule> {
  const waiting = new Map<string, WaitingModule>();
  const awaiting = orderedSources.filter(awaitsOutsideFunctions);
  if (awaiting.length === 0) return waiting;
  for (const source of orderedSources) {
    const after = importedSources(program, source).flatMap((imported) => waiting.get(imported.fileName) ?? []);
    const awaits = awaiting.includes(source);
    if (awaits || after.length > 0) waiting.set(source.fileName, { index: waiting.size, awaits, after: [...new Set(after)], late: new Set() });
  }
  return waiting;
}

const RUN_READY = "__ntsc_modules_run_ready";
/** Called when nothing keeps the program alive (`features/async`). */
export const MODULES_END = "__ntsc_modules_end";
const bodyName = (module: WaitingModule): string => `__ntsc_module_${module.index}_body`;
const startName = (module: WaitingModule): string => `__ntsc_module_${module.index}_start`;
/** The variables that the thread of a task may not read. */
export const lateNames = (modules: ReadonlyMap<string, WaitingModule> | undefined): string[] => [...modules?.values() ?? []].flatMap(({ late }) => [...late]);

const startedName = (module: WaitingModule): string => `__ntsc_module_${module.index}_started`;
const doneName = (module: WaitingModule): string => `__ntsc_module_${module.index}_done`;

const ident = (name: string): IRNode => ({ kind: "Identifier", name });
const call = (name: string): IRNode => ({ kind: "Call", callee: { kind: "Identifier", name }, args: [] });
const flag = (value: boolean): IRNode => ({ kind: "BooleanLiteral", value });
const assign = (name: string, value: IRNode): TopLevelStmt =>
  ({ kind: "expr", ir: { kind: "Assignment", op: "assign", target: { kind: "Identifier", name }, value } });

/** What is already there where a module that waits starts: the classes made before it, by name, and the functions that make the static fields. */
export interface MadeBefore {
  readonly classes: Set<string>;
  readonly functions: readonly TopLevelStmt[];
  /** The declarations that a feature reads at the top of the module (`FeatureModule.compiledNames`). */
  readonly compiled: ReadonlySet<string>;
}

function isClassLiteral(value: IRNode): boolean {
  return value.kind === "ObjectLiteral" && value.properties.some(({ key }) => key === "__classKind");
}

/** The classes that these statements of a module that does not wait make. */
export function madeClasses(statements: readonly TopLevelStmt[]): string[] {
  return statements.flatMap((stmt) => stmt.kind === "decl" && isClassLiteral(stmt.initializer) ? [stmt.name] : []);
}

/**
 * The value can be there before the module runs, and nobody can tell: a function outside of every block, a constant, or an object, a list or a class
 * made only of them. The thread of a task, which does not run the module, has only these.
 */
function isReadyBefore(value: IRNode, before: MadeBefore): boolean {
  switch (value.kind) {
    case "Closure": return value.environment.kind === "NullLiteral";
    case "Literal": case "StringLiteral": case "BooleanLiteral": case "NullLiteral": case "UndefinedLiteral": return true;
    case "ArrayLiteral": return value.elements.every((element) => isReadyBefore(element, before));
    case "ObjectLiteral":
      return value.properties.every((property) => isReadyBefore(property.value, before)) &&
        (!isClassLiteral(value) || value.properties.every(({ key, value: members }) => key !== "__staticMembers" || !runsSteps(members, before)));
    case "Identifier": return before.classes.has(value.name);
    default: return false;
  }
}

/** Whether a static field or block of a class does more than give a constant: `static readonly first = await one` is only known when the class is made. */
function runsSteps(members: IRNode, before: MadeBefore): boolean {
  if (members.kind !== "ArrayLiteral") return true;
  return members.elements.some((member) => {
    const step = member.kind === "ObjectLiteral" ? member.properties.find(({ key }) => key === "initializer")?.value : undefined;
    if (step === undefined) return false;
    if (step.kind !== "Closure") return true;
    const made = before.functions.find((one) => one.kind === "function" && one.name === step.functionName);
    const [only, ...more] = made?.kind === "function" ? made.body : [];
    return only?.kind !== "return" || only.value === undefined || more.length > 0 || !isReadyBefore(only.value, before);
  });
}

/** What the compiler calls a function of the JSX runtime: one name for every file, so no file may give it a value of its own. */
const isJsxRuntime = (stmt: TopLevelStmt): boolean => stmt.kind === "decl" && stmt.name.startsWith(JSX_RUNTIME_PREFIX);

/** The statements of a module that waits: what it declares stays in the flat list, for the functions of any module, and the rest is its body. */
export function waitingModuleStatements(module: WaitingModule, statements: readonly TopLevelStmt[], before: MadeBefore): TopLevelStmt[] {
  const declared: TopLevelStmt[] = [], body: TopLevelStmt[] = [];
  for (const stmt of statements) {
    if (stmt.kind === "function" || (stmt.kind === "decl" && (before.compiled.has(stmt.name) || isJsxRuntime(stmt) || isReadyBefore(stmt.initializer, before)))) {
      declared.push(stmt);
      if (stmt.kind === "decl" && isClassLiteral(stmt.initializer)) before.classes.add(stmt.name);
    } else if (stmt.kind === "decl") {
      module.late.add(stmt.name);
      declared.push({ kind: "decl", name: stmt.name, initializer: { kind: "UndefinedLiteral" } });
      body.push(assign(stmt.name, stmt.initializer));
    } else body.push(stmt);
  }
  const done: TopLevelStmt[] = [assign(doneName(module), flag(true))];
  const start: TopLevelStmt = {
    kind: "function", name: startName(module), params: [], ...(module.awaits ? { isAsync: true } : {}),
    body: [
      assign(startedName(module), flag(true)),
      { kind: "expr", ir: module.awaits ? { kind: "AwaitExpression", operand: call(bodyName(module)) } : call(bodyName(module)) },
      ...done,
      // A module without `await` is run by the walk below, which goes on to the next.
      ...(module.awaits ? [{ kind: "expr", ir: call(RUN_READY) } satisfies TopLevelStmt] : []),
    ],
  };
  return [
    ...declared,
    { kind: "decl", name: startedName(module), initializer: flag(false) },
    { kind: "decl", name: doneName(module), initializer: flag(false) },
    { kind: "function", name: bodyName(module), params: [], ...(module.awaits ? { isAsync: true } : {}), body },
    start,
    ...(module.after.length === 0 ? [{ kind: "expr", ir: call(startName(module)) } satisfies TopLevelStmt] : []),
  ];
}

/**
 * What is common to them. `RUN_READY`, called each time a module ends, runs, in the order of the imports, those that waited only for modules
 * already done. `MODULES_END` tells of a program that ends before its last module, the entry, which waits for all the others.
 */
export function runReadyModules(waiting: Iterable<WaitingModule>): TopLevelStmt[] {
  const modules = [...waiting], entry = modules.at(-1);
  if (entry === undefined) return [];
  const body = modules.filter((module) => module.after.length > 0).map((module): TopLevelStmt => ({
    kind: "if",
    condition: module.after.reduce<IRNode>(
      (all, one) => ({ kind: "Binary", op: "and", left: all, right: ident(doneName(one)) }),
      { kind: "Unary", op: "not", operand: ident(startedName(module)) },
    ),
    then: [{ kind: "expr", ir: call(startName(module)) }],
  }));
  return [
    { kind: "function", name: RUN_READY, params: [], body },
    {
      kind: "function", name: MODULES_END, params: [],
      body: [{ kind: "if", condition: { kind: "Unary", op: "not", operand: ident(doneName(entry)) }, then: [{ kind: "expr", ir: call("__ntsc_async_unsettled") }] }],
    },
  ];
}
