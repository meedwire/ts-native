/**
 * `for...of`, a spread, an array pattern, `Array.from`, `new Set` and `new Map` over what has its own `[Symbol.iterator]`.
 *
 * The type decides, while the program compiles: a list, a `Map`, a `Set` and a string keep the walks they had, and what
 * walks itself follows the protocol (`next()`, and `return()` when the walk ends first). `Iterable<T>` may be either, so
 * a program that writes an iterator asks each value of that type which it is, once for each walk.
 *
 * `for await` follows the same protocol through `[Symbol.asyncIterator]`, with an `await` at each step; what is not async is asked by the runtime
 * of async generators, which waits for each value.
 */
import ts from "typescript";
import type { IRIdentifier, IRNode, SourceLoc, TopLevelStmt } from "../ir/nodes.ts";
import { ASYNC_ITERATOR_KEY, ITERATOR_KEY } from "../ir/private-key.ts";
import { symbolKey } from "./property-key.ts";

/** `own`: by the protocol. `open`: a list or that. `none`: as the compiler walks its own collections. */
export type WalkKind = "own" | "open" | "none";

/** Interfaces of the standard library that a list and a value with its own iterator both have. */
const OPEN: ReadonlySet<string> = new Set(["Iterable", "IterableIterator", "IteratorObject"]);

const isOfLibrary = (declaration: ts.Node): boolean => declaration.getSourceFile().isDeclarationFile;

/** `function*`, or a method written with `*`. */
export function isGenerator(node: ts.Node): boolean {
  return (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isMethodDeclaration(node)) && node.asteriskToken !== undefined;
}

/** Some node of `source` is one of those. `sign`: a text that every one of them has. */
function writes(source: ts.SourceFile, sign: string, wanted: (node: ts.Node) => boolean): boolean {
  if (source.isDeclarationFile || !source.text.includes(sign)) return false;
  const visit = (node: ts.Node): boolean => wanted(node) || ts.forEachChild(node, visit) === true;
  return ts.forEachChild(source, visit) === true;
}

const isAsync = (node: ts.Node): boolean => ts.canHaveModifiers(node) && ts.getModifiers(node)?.some((one) => one.kind === ts.SyntaxKind.AsyncKeyword) === true;

export const writesGenerator = (source: ts.SourceFile): boolean => writes(source, "*", (node) => isGenerator(node) && !isAsync(node));
export const writesAsyncGenerator = (source: ts.SourceFile): boolean => writes(source, "*", (node) => isGenerator(node) && isAsync(node));

/** The program writes a `[Symbol.iterator]` or a generator. */
export function writesIterator(source: ts.SourceFile): boolean {
  return writes(source, "Symbol.iterator", (node) => ts.isComputedPropertyName(node) && symbolKey(node.expression) === ITERATOR_KEY) || writesGenerator(source);
}

/** `[Symbol.iterator]` of `type`, whoever declares it. */
function iteratorOf(type: ts.Type, checker: ts.TypeChecker): ts.Symbol | undefined {
  return checker.getPropertiesOfType(checker.getApparentType(type)).find((property) => property.escapedName.toString().startsWith("__@iterator@"));
}

/** The object of a generator: only a `function*` of the program makes one. */
const isOfGenerator = ({ parent }: ts.Declaration): boolean => ts.isInterfaceDeclaration(parent) && isOfLibrary(parent) && parent.name.text === "Generator";

/** The same, when the program declares it, itself or by a `function*`. */
function ownIteratorOf(type: ts.Type, checker: ts.TypeChecker): ts.Symbol | undefined {
  const iterator = iteratorOf(type, checker);
  return iterator?.declarations?.some((declaration) => !isOfLibrary(declaration) || isOfGenerator(declaration)) === true ? iterator : undefined;
}

/** The type says only that it can be walked: it is one of `OPEN`, or an interface of the program that extends one. */
function isOpen(type: ts.Type, checker: ts.TypeChecker): boolean {
  return (iteratorOf(type, checker)?.declarations ?? []).some(({ parent }) => ts.isInterfaceDeclaration(parent) && isOfLibrary(parent) && OPEN.has(parent.name.text));
}

/** `members`: what the value can be, one type for each. */
export function walkKind(members: readonly ts.Type[], checker: ts.TypeChecker): WalkKind {
  const own = members.filter((member) => ownIteratorOf(member, checker) !== undefined).length;
  if (own > 0 && own === members.length) return "own";
  return own > 0 || members.some((member) => isOpen(member, checker)) ? "open" : "none";
}

/** `[Symbol.asyncIterator]` of `type`, whoever declares it. */
function asyncIteratorOf(type: ts.Type, checker: ts.TypeChecker): ts.Symbol | undefined {
  return checker.getPropertiesOfType(checker.getApparentType(type)).find((property) => property.escapedName.toString().startsWith("__@asyncIterator@"));
}

/** How `for await` walks the value. `async`: it always has an async iterator. `any`: the runtime asks which it has. */
export type AwaitKind = "async" | "any";

export function awaitWalk(members: readonly ts.Type[], checker: ts.TypeChecker): AwaitKind {
  return members.length > 0 && members.every((member) => asyncIteratorOf(member, checker) !== undefined) ? "async" : "any";
}

/** The program has a `for await` that needs the runtime of async generators. */
export function writesAwaitWalk(source: ts.SourceFile, checker: ts.TypeChecker): boolean {
  return writes(source, "await", (node) => {
    if (!ts.isForOfStatement(node) || node.awaitModifier === undefined) return false;
    const type = checker.getTypeAtLocation(node.expression);
    return awaitWalk(type.isUnion() ? type.types : [type], checker) === "any";
  });
}

/** The value has an async iterator that is not a property of its object: a class of the system, which has its own walk (`ReadableStream`). */
export function walksBySystem(type: ts.Type, checker: ts.TypeChecker): boolean {
  return asyncIteratorOf(type, checker)?.declarations?.some((declaration) => isOfLibrary(declaration) && ts.isClassDeclaration(declaration.parent)) === true;
}

/** `node` is an argument of a function of the library that walks it: its runtime takes a list. */
export function entersLibraryWalk(node: ts.Expression, checker: ts.TypeChecker): boolean {
  const call = node.parent;
  if (!ts.isCallExpression(call) && !ts.isNewExpression(call)) return false;
  const declaration = checker.getResolvedSignature(call)?.declaration, wanted = checker.getContextualType(node);
  return declaration !== undefined && isOfLibrary(declaration) && wanted !== undefined && (wanted.isUnion() ? wanted.types : [wanted]).some((part) => isOpen(part, checker));
}

/** Every value of the type is the object of a generator, whose body the loop can run without a `{ value, done }` for each turn. */
export function walksGenerator(members: readonly ts.Type[], checker: ts.TypeChecker): boolean {
  return members.length > 0 && members.every((member) => iteratorOf(member, checker)?.declarations?.every(isOfGenerator) === true);
}

/** Whether the iterator can be told that the walk ended: `Iterator<T>` always may. */
export function iteratorReturns(members: readonly ts.Type[], checker: ts.TypeChecker): boolean {
  return members.some((member) => {
    const iterator = ownIteratorOf(member, checker);
    const made = iterator === undefined ? undefined : checker.getTypeOfSymbol(iterator).getCallSignatures()[0]?.getReturnType();
    return made === undefined || checker.getPropertyOfType(made, "return") !== undefined;
  });
}

/** The runtime of the walks (`features/array/runtime/iterator.ts`). */
export const ITERATOR_RUNTIME = { take: "__ntsc_iterator_take", open: "__ntsc_iterator_open" };
/** And of a generator (`features/async/runtime/generator.ts`): its frame, which the others take. */
const GENERATOR_RUNTIME = { frame: "__ntsc_generator_frame", resume: "__ntsc_generator_resume", ended: "__ntsc_generator_ended" };
const AWAIT_WALK = "__ntsc_async_generator_walk";

const literal = (value: boolean): IRNode => ({ kind: "BooleanLiteral", value });
const breaks: TopLevelStmt[] = [{ kind: "break" }];

/** `source[Symbol.iterator]()`; a list of an `open` source gives null. */
function opened(source: IRNode, kind: WalkKind, waits: AwaitKind | undefined): IRNode {
  if (kind === "open" || waits === "any") {
    return { kind: "Call", callee: { kind: "Identifier", name: waits === "any" ? AWAIT_WALK : ITERATOR_RUNTIME.open }, args: [source] };
  }
  return { kind: "Call", callee: { kind: "MemberAccess", object: source, property: waits === "async" ? ASYNC_ITERATOR_KEY : ITERATOR_KEY, computed: false }, args: [], thisArg: source };
}

/**
 * The walk of `for (const variable of source) body`. `returns`: the iterator may have a `return()`, called when the loop ends by a `break`,
 * a `return`, a `throw` or an outer `continue`, and not after `next()` said it was the end or threw.
 */
export function lowerIteratorLoop(params: {
  readonly source: IRNode;
  readonly kind: WalkKind;
  readonly generator: boolean;
  /** `for await`: `next()` and `return()` give promises. */
  readonly waits: AwaitKind | undefined;
  readonly returns: boolean;
  readonly variable: string;
  /** The declaration of the variable, with what the checker knows of it. */
  readonly bind: (value: IRNode) => TopLevelStmt[];
  readonly label: string | undefined;
  readonly body: readonly TopLevelStmt[];
  readonly id: number;
  readonly loc: SourceLoc | undefined;
}): TopLevelStmt[] {
  const { kind, generator, waits, returns, variable, loc } = params;
  const local = (name: string): IRIdentifier => ({ kind: "Identifier", name: `__ntsc_walk_${name}_${params.id}` });
  const source = local("source"), walk = local("iterator"), step = local("step"), open = local("open"), at = local("at");
  const member = (object: IRNode, property: string): IRNode => ({ kind: "MemberAccess", object, property, computed: false });
  const call = (property: string): IRNode => {
    const made: IRNode = { kind: "Call", callee: { kind: "MemberAccess", object: walk, property, computed: false }, args: [], thisArg: walk };
    return waits !== undefined ? { kind: "AwaitExpression", operand: made, loc } : made;
  };
  const ask = (name: string, ...args: IRNode[]): IRNode => ({ kind: "Call", callee: { kind: "Identifier", name }, args });
  const resume = (mode: number): IRNode => ask(GENERATOR_RUNTIME.resume, walk, { kind: "UndefinedLiteral" }, { kind: "Literal", value: mode });
  const set = (target: IRIdentifier, value: IRNode): TopLevelStmt => ({ kind: "expr", ir: { kind: "Assignment", op: "assign", target, value } });
  const bind = (value: IRNode): TopLevelStmt[] => kind === "open" ? [set({ kind: "Identifier", name: variable }, value)] : params.bind(value);
  const byProtocol: TopLevelStmt[] = [
    ...(returns ? [set(open, literal(false))] : []),
    { kind: "decl", name: step.name, initializer: generator ? resume(0) : call("next") },
    { kind: "if", condition: generator ? ask(GENERATOR_RUNTIME.ended, walk) : member(step, "done"), then: breaks },
    ...(returns ? [set(open, literal(true))] : []),
    ...bind(generator ? step : member(step, "value")),
  ];
  const byIndex: TopLevelStmt[] = [
    { kind: "if", condition: { kind: "Binary", op: "ge", left: at, right: member(source, "length") }, then: breaks },
    ...bind({ kind: "MemberAccess", object: source, property: at, computed: true }),
    set(at, { kind: "Binary", op: "add", left: at, right: { kind: "Literal", value: 1 } }),
  ];
  const loop: TopLevelStmt = {
    kind: "while",
    condition: literal(true),
    body: [
      ...(kind === "open" ? [
        { kind: "decl", name: variable, initializer: { kind: "UndefinedLiteral" } },
        { kind: "if", condition: { kind: "Binary", op: "strictEq", left: walk, right: { kind: "NullLiteral" } }, then: byIndex, else: byProtocol },
      ] satisfies TopLevelStmt[] : byProtocol),
      ...params.body,
    ],
    ...(params.label === undefined ? {} : { label: params.label }),
    loc,
  };
  return [
    { kind: "decl", name: source.name, initializer: params.source },
    { kind: "decl", name: walk.name, initializer: generator ? ask(GENERATOR_RUNTIME.frame, source) : opened(source, kind, waits) },
    ...(kind === "open" ? [{ kind: "decl", name: at.name, initializer: { kind: "Literal", value: 0 } } satisfies TopLevelStmt] : []),
    ...(returns ? [
      { kind: "decl", name: open.name, initializer: literal(false) },
      {
        kind: "try",
        tryBody: [loop],
        finallyBlock: generator ? [{ kind: "if", condition: open, then: [{ kind: "expr", ir: resume(2) }] }] : [{
          kind: "if",
          condition: { kind: "Binary", op: "and", left: open, right: { kind: "Binary", op: "strictNe", left: member(walk, "return"), right: { kind: "UndefinedLiteral" } } },
          then: [{ kind: "expr", ir: call("return") }],
        }],
      },
    ] satisfies TopLevelStmt[] : [loop]),
  ];
}
