/**
 * The writes of a program that calls `Object.freeze`: each one asks first whether the object is frozen (features/globals/runtime/frozen.ts), after
 * its value is known and before it changes anything, as JavaScript does. A program that never freezes has none of this.
 */
import ts from "typescript";
import type { IRIdentifier, IRNode, SourceLoc } from "../ir/nodes.ts";
import { NATIVE_SEQUENCE_INTRINSIC } from "../features/ts/catalog.ts";

/** What this file needs of the lowering. */
export interface WriteLowering {
  lower: (node: ts.Expression) => IRNode;
  /** `node`, lowered where it is found inside of `then`, becomes `value`. */
  replacing: (node: ts.Expression, value: IRNode, then: () => IRNode) => IRNode;
  temporary: () => string;
  checker: ts.TypeChecker;
  /** Reading the property runs a function of the program. */
  isAccessor: (node: ts.PropertyAccessExpression, kind: "get" | "set") => boolean;
  loc: SourceLoc | undefined;
}

/** The methods that write in the list they are called on, and with how many elements they start to write. */
const LIST_WRITES: ReadonlyMap<string, number> = new Map([
  ["push", 0], ["pop", 0], ["shift", 0], ["unshift", 0], ["splice", 0], ["sort", 2], ["fill", 1], ["copyWithin", 2], ["reverse", 2],
]);
const LOGICAL: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.QuestionQuestionEqualsToken, ts.SyntaxKind.BarBarEqualsToken, ts.SyntaxKind.AmpersandAmpersandEqualsToken,
]);

const call = (name: string, args: IRNode[], loc: SourceLoc | undefined): IRNode => ({ kind: "Call", callee: { kind: "Identifier", name, loc }, args, loc });
export const frozenWrite = (holder: IRNode, value: IRNode, loc: SourceLoc | undefined): IRNode => call("__ntsc_frozen_write", [holder, value], loc);

function bare(node: ts.Expression): ts.Expression {
  while (ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) node = node.expression;
  return node;
}

/** Evaluating it changes nothing and runs nothing of the program: it can wait until after the question. */
function isQuiet(node: ts.Expression, on: WriteLowering): boolean {
  node = bare(node);
  if (ts.isIdentifier(node) || ts.isLiteralExpression(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node)) return true;
  if ([ts.SyntaxKind.ThisKeyword, ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword, ts.SyntaxKind.NullKeyword].includes(node.kind)) return true;
  if (ts.isPropertyAccessExpression(node)) return !on.isAccessor(node, "get") && isQuiet(node.expression, on);
  if (ts.isElementAccessExpression(node)) return isQuiet(node.expression, on) && isQuiet(node.argumentExpression, on);
  if (ts.isPrefixUnaryExpression(node)) return node.operator !== ts.SyntaxKind.PlusPlusToken && node.operator !== ts.SyntaxKind.MinusMinusToken && isQuiet(node.operand, on);
  if (ts.isBinaryExpression(node)) {
    const operator = node.operatorToken.kind;
    return (operator < ts.SyntaxKind.FirstAssignment || operator > ts.SyntaxKind.LastAssignment) && isQuiet(node.left, on) && isQuiet(node.right, on);
  }
  return false;
}

/** The `o` of `o.k` or `o[k]`, when a write there can meet a frozen object. A `#name` is written even in a frozen one. */
function writtenHolder(target: ts.Expression, on: WriteLowering): ts.Expression | null {
  const place = bare(target);
  if (ts.isPropertyAccessExpression(place)) return ts.isPrivateIdentifier(place.name) || on.isAccessor(place, "set") ? null : place.expression;
  return ts.isElementAccessExpression(place) ? place.expression : null;
}

/** `xs` and what `m` asks, when `node` is `xs.m(...)` with a method that writes in the list. */
function listWritten(node: ts.CallExpression, checker: ts.TypeChecker): { list: ts.Expression; least: number } | null {
  if (!ts.isPropertyAccessExpression(node.expression)) return null;
  const least = LIST_WRITES.get(node.expression.name.text);
  if (least === undefined) return null;
  const owner = checker.getSymbolAtLocation(node.expression.name)?.declarations?.[0]?.parent;
  return owner !== undefined && ts.isInterfaceDeclaration(owner) && owner.name.text === "Array" ? { list: node.expression.expression, least } : null;
}

/**
 * `ask(holder, value)` around the value of the write; one that runs nothing is written after the question instead, so the write stays the one it was.
 * The holder is read twice: one that is not a name waits in a temporary.
 */
function guarded(
  node: ts.Expression, holder: ts.Expression, value: ts.Expression | undefined, always: boolean,
  ask: (holder: IRNode, value: IRNode) => IRNode, on: WriteLowering,
): IRNode {
  const { loc } = on, waits = value === undefined || !always && isQuiet(value, on);
  const steps: IRNode[] = [];
  let held: IRNode, place = (then: () => IRNode): IRNode => then();
  if (bare(holder).kind === ts.SyntaxKind.ThisKeyword || waits && isQuiet(holder, on)) held = on.lower(holder);
  else {
    const kept: IRIdentifier = { kind: "Identifier", name: on.temporary(), loc };
    steps.push({ kind: "Assignment", op: "assign", target: kept, value: on.lower(holder), loc });
    held = { ...kept };
    place = (then) => on.replacing(holder, { ...kept }, then);
  }
  const write = place(() => (waits || value === undefined ? on.lower(node) : on.replacing(value, ask(held, on.lower(value)), () => on.lower(node))));
  if (waits) steps.push(ask(held, { kind: "UndefinedLiteral", loc }));
  return steps.length === 0 ? write : call(NATIVE_SEQUENCE_INTRINSIC, [...steps, write], loc);
}

/** `node` with its question, or null when it writes in no object of the program. */
export function lowerFrozenWrite(node: ts.Expression, on: WriteLowering): IRNode | null {
  const write = (holder: IRNode, value: IRNode): IRNode => frozenWrite(holder, value, on.loc);
  if (ts.isBinaryExpression(node)) {
    const operator = node.operatorToken.kind;
    if (operator < ts.SyntaxKind.FirstAssignment || operator > ts.SyntaxKind.LastAssignment) return null;
    const holder = writtenHolder(node.left, on);
    return holder === null ? null : guarded(node, holder, node.right, LOGICAL.has(operator), write, on);
  }
  if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
    if (node.operator !== ts.SyntaxKind.PlusPlusToken && node.operator !== ts.SyntaxKind.MinusMinusToken) return null;
    const holder = writtenHolder(node.operand, on);
    return holder === null ? null : guarded(node, holder, undefined, false, write, on);
  }
  if (ts.isDeleteExpression(node)) {
    const place = bare(node.expression);
    if (ts.isPropertyAccessExpression(place)) {
      return guarded(node, place.expression, undefined, false, (holder) => call("__ntsc_frozen_delete", [holder, { kind: "StringLiteral", value: place.name.text, loc: on.loc }], on.loc), on);
    }
    if (!ts.isElementAccessExpression(place)) return null;
    const { argumentExpression: key } = place, { loc } = on, value = on.lower(key), held: IRIdentifier = { kind: "Identifier", name: on.temporary(), loc };
    return on.replacing(key, held, () => guarded(node, place.expression, undefined, false, (holder) => call(NATIVE_SEQUENCE_INTRINSIC, [
      { kind: "Assignment", op: "assign", target: { ...held }, value, loc }, call("__ntsc_frozen_delete", [holder, held], loc),
    ], loc), on));
  }
  if (!ts.isCallExpression(node)) return null;
  const written = listWritten(node, on.checker);
  if (written !== null) {
    const last = node.arguments.at(-1);
    return guarded(node, written.list, last !== undefined && ts.isSpreadElement(last) ? last.expression : last, false,
      (list, value) => call("__ntsc_frozen_list", [list, { kind: "Literal", value: written.least, loc: on.loc }, value], on.loc), on);
  }
  return null;
}
