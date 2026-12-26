/**
 * `using` and `await using`: the rest of the block runs in a `try`, and what was held is freed when it ends, by whatever way.
 *
 * A declaration holds the rest of its block, so the last one is freed first, and one that throws while it is made frees those before it.
 * What the type says is not asked while the program runs: only a value that may be `null` is tested, and only an `await using` of a value
 * that may have either method looks for the async one.
 */
import ts from "typescript";
import { builtinErrorBaseClass } from "../features/ts/catalog.ts";
import type { IRIdentifier, IRNode, SourceLoc, TopLevelStmt } from "../ir/nodes.ts";
import { ASYNC_DISPOSE_KEY, DISPOSE_KEY } from "../ir/private-key.ts";

/** `using` or `await using`. */
export const isUsingList = (node: ts.Node): node is ts.VariableDeclarationList => ts.isVariableDeclarationList(node) && (node.flags & ts.NodeFlags.Using) !== 0;
const isAwaitUsing = (node: ts.Node): boolean => (node.flags & ts.NodeFlags.AwaitUsing) === ts.NodeFlags.AwaitUsing;

/** The function around `node` stops there: an `await`, a `for await` or an `await using`. */
export function awaitsAt(node: ts.Node): boolean {
  return ts.isAwaitExpression(node) || (ts.isForOfStatement(node) && node.awaitModifier !== undefined) || (isUsingList(node) && isAwaitUsing(node));
}

/** The name of a `SuppressedError`, and what V8 writes in the one it makes. */
export const SUPPRESSED = "SuppressedError";
const SUPPRESSED_MESSAGE = "An error was suppressed during disposal";

/** `new SuppressedError(error, suppressed, message)`: of the class of the prelude, whose two fields have their place (`builtin-errors.ts`). */
export const newSuppressedError = (args: IRNode[], loc?: SourceLoc): IRNode =>
  ({ kind: "Call", callee: { kind: "Identifier", name: builtinErrorBaseClass(SUPPRESSED), loc }, args, isNew: true, loc });

/** The program holds something with `using`, or names a `SuppressedError`. */
export function makesSuppressedError(node: ts.Node): boolean {
  return isUsingList(node) || (ts.isIdentifier(node) && node.text === SUPPRESSED);
}

/** What the type says of a held value. */
export interface Held {
  /** It may be `null` or `undefined`, and then nothing is freed. */
  readonly maybeNone: boolean;
  /** `await using`: it has `[Symbol.asyncDispose]`, or the running program looks which of the two it has. Undefined for a `using`. */
  readonly waits: "async" | "any" | undefined;
}

const hasSymbol = (type: ts.Type, name: string, checker: ts.TypeChecker): boolean =>
  checker.getPropertiesOfType(checker.getApparentType(type)).some((property) => property.escapedName.toString().startsWith(`__@${name}@`));

export function heldBy(declaration: ts.VariableDeclaration, checker: ts.TypeChecker | undefined): Held {
  const waits = isAwaitUsing(declaration.parent);
  if (checker === undefined) return { maybeNone: true, waits: waits ? "any" : undefined };
  const type = checker.getTypeAtLocation(declaration), parts = type.isUnion() ? type.types : [type];
  const isNone = (part: ts.Type): boolean => (part.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0;
  return {
    maybeNone: parts.some(isNone),
    waits: !waits ? undefined : parts.every((part) => isNone(part) || hasSymbol(part, "asyncDispose", checker)) ? "async" : "any",
  };
}

/**
 * Where a block with several of them says whether the `await` of a `null` is owed: a block waits once for all of its nulls, and not at all
 * when it waited for something else. 1: owed. 2: something was waited for.
 */
export interface Owed {
  readonly variable: IRIdentifier;
}

export const owes = (held: readonly Held[]): boolean => held.length > 1 && held.some((one) => one.waits !== undefined && one.maybeNone);

const literal = (value: number): IRNode => ({ kind: "Literal", value });
const statement = (ir: IRNode): TopLevelStmt => ({ kind: "expr", ir });
const awaited = (operand: IRNode): TopLevelStmt => statement({ kind: "AwaitExpression", operand });
const aTurn = (): TopLevelStmt => awaited({ kind: "UndefinedLiteral" });
const set = (target: IRIdentifier, value: IRNode): TopLevelStmt => statement({ kind: "Assignment", op: "assign", target, value });
const isNot = (left: IRNode, right: IRNode): IRNode => ({ kind: "Binary", op: "strictNe", left, right });
const when = (condition: IRNode, then: TopLevelStmt[], otherwise: TopLevelStmt[] = []): TopLevelStmt =>
  ({ kind: "if", condition, then, ...(otherwise.length === 0 ? {} : { else: otherwise }) });

/** Frees `value`, which a block holds. `last`: nothing else of the block is left to free. */
function freed(value: IRNode, { maybeNone, waits }: Held, owed: Owed | undefined, last: boolean): TopLevelStmt[] {
  const call = (property: string): IRNode => ({ kind: "Call", callee: { kind: "MemberAccess", object: value, property, computed: false }, args: [], thisArg: value });
  const payOwed = (): TopLevelStmt[] =>
    owed === undefined ? [] : [when({ kind: "Binary", op: "strictEq", left: owed.variable, right: literal(1) }, [aTurn(), set(owed.variable, literal(0))])];
  const waited: TopLevelStmt[] = owed === undefined ? [] : [set(owed.variable, literal(2))];
  const byAsync: TopLevelStmt[] = [...waited, awaited(call(ASYNC_DISPOSE_KEY))];
  // The promise of a `[Symbol.dispose]()` that throws is waited for too.
  const bySync: TopLevelStmt[] = [...waited, { kind: "try", tryBody: [statement(call(DISPOSE_KEY))], finallyBlock: [aTurn()] }];
  const free = waits === undefined
    ? [...payOwed(), statement(call(DISPOSE_KEY))]
    : waits === "async" ? byAsync
    : [when(isNot({ kind: "MemberAccess", object: value, property: ASYNC_DISPOSE_KEY, computed: false }, { kind: "UndefinedLiteral" }), byAsync, bySync)];
  const none: TopLevelStmt[] = waits === undefined ? []
    : owed === undefined ? [aTurn()]
    : [when({ kind: "Binary", op: "strictEq", left: owed.variable, right: literal(0) }, [set(owed.variable, literal(1))])];
  const some: IRNode = { kind: "Binary", op: "and", left: isNot(value, { kind: "NullLiteral" }), right: isNot(value, { kind: "UndefinedLiteral" }) };
  return [...(maybeNone ? [when(some, free, none)] : free), ...(last ? payOwed() : [])];
}

/** `rest`, which has `value`, and then its end. An error of the end hides the one of the rest: a `SuppressedError` has both. */
export function lowerHeld(params: { readonly value: IRNode; readonly held: Held; readonly owed: Owed | undefined; readonly last: boolean; readonly rest: TopLevelStmt[]; readonly id: number }): TopLevelStmt[] {
  const local = (name: string): IRIdentifier => ({ kind: "Identifier", name: `__ntsc_held_${name}_${params.id}` });
  const open = local("open"), error = local("error"), second = local("second");
  const end = (): TopLevelStmt[] => freed(params.value, params.held, params.owed, params.last);
  const suppressed = newSuppressedError([second, error, { kind: "StringLiteral", value: SUPPRESSED_MESSAGE }]);
  return [
    { kind: "decl", name: open.name, initializer: { kind: "BooleanLiteral", value: true } },
    {
      kind: "try",
      tryBody: params.rest,
      catchClause: {
        variable: error.name,
        body: [
          set(open, { kind: "BooleanLiteral", value: false }),
          { kind: "try", tryBody: end(), catchClause: { variable: second.name, body: [{ kind: "throw", expression: suppressed }] } },
          { kind: "throw", expression: error },
        ],
      },
      finallyBlock: [when(open, end())],
    },
  ];
}
