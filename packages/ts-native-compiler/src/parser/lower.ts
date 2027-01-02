import { isNativeModuleType } from "../optimizer/native-typed-receiver.ts";
import { typeIsTypedArray, typedElementKind } from "./typed-array-type.ts";
import { isLogicalCode, logicalNode, operationNode } from "../ir/operation.ts";
import { enumMemberValue, enumObject, isNamedDeclaration } from "./enum.ts";
import { constantValue, symbolKey, propertyKeyText } from "./property-key.ts";
import { isLiteralAccessor, isMadeByLiteralOf } from "./literal-accessor.ts";
import { functionProperty } from "./function-properties.ts";
import { heldBy, isUsingList, lowerHeld, newSuppressedError, owes, SUPPRESSED, type Owed } from "./using.ts";
import { awaitWalk, entersLibraryWalk, iteratorReturns, walksGenerator, ITERATOR_RUNTIME, lowerIteratorLoop, walkKind, type WalkKind } from "./own-iterator.ts";
import { matchReader, matchReaderAt } from "../features/regexp/match-members.ts";
import { memberNameKey, privateNameOwner } from "./private-name.ts";
import { foreignTextNeeded } from "./foreign-text.ts";
import { arrayMade } from "./array-constructor.ts";
import { namespaceHasValues } from "./namespace.ts";
import { liveLoop } from "./live-loop.ts";
import { assignedToPattern, isBuiltinSetConstructor, nodeIsStringIterable, nodeMayBeString, typeIsString } from "./string-iterable.ts";
import { assignmentPatternType } from "./pattern-type.ts";
import { isOpenType, typeIs } from "./type-is.ts";
import { buildJniExportName } from "../features/jni/symbols.ts";
import { EVENT_TARGET_GLOBALS, isEventTargetGlobal } from "../features/events/index.ts";
import { TEXT_ENCODING_GLOBALS, isTextEncodingGlobal } from "../features/util/index.ts";
import { WEB_GLOBALS, isWebAsyncIterable, isWebGlobal, isWebIterable } from "../features/web/index.ts";
import { defaultExportBindingName } from "../runtime/default-export.ts";
import { nativeAbiFunctionKey, nativeAbiRegistrationSiteKey, readNativeAbiAnnotation } from "../features/ffi/abi-annotation.ts";
/**
 * Lowers TypeScript AST to our custom IR.
 * Focus: expressions (literals, operators, access, optional chaining, nullish coalescing).
 */

import ts from "typescript";
import type {
  IRTypeHint,
  IRFunctionDeclaration,
  IRNode,
  IRSwitchStatement,
  IRLiteral,
  IRBinary,
  IRUnary,
  IRAssignment,
  IRIdentifier,
  IRMemberAccess,
  IRNullishCoalescing,
  IRCall,
  IRConditional,
  IRTemplateLiteral,
  IRTaggedTemplate,
  IRTryStatement,
  ArithmeticOp,
  LogicalOp,
  ComparisonOp,
  BitwiseOp,
  AssignOp,
  SourceLoc,
} from "../ir/nodes.ts";
import {
  JSX_RUNTIME_FRAGMENT_NAME,
  JSX_RUNTIME_JSX_NAME,
  JSX_RUNTIME_REACTIVE_NAME,
  JSX_RUNTIME_COMPONENT_NAME,
  componentCallOf,
  isComponentTagName,
  forwardsReactiveChildren,
  jsxExpressionContainsReactiveGetCall,
} from "../pipeline/tsx.ts";
import type { WaitingModule } from "../pipeline/module-await.ts";
import { isObjectPrototypeValue, mayBeInstance, readDefineProperty, readSetPrototype } from "../features/globals/object-forms.ts";
import { isStructuredClone, mayHoldObjectKeys } from "../features/globals/structured-clone.ts";
import { intlPlan } from "../features/intl/calls.ts";
import { isPlan, type IntlPlan } from "../features/intl/plan.ts";
import { frozenWrite, lowerFrozenWrite } from "./frozen-writes.ts";
import { builtinErrorBaseClass, builtinErrorIndex, NATIVE_ARRAY_APPEND, NATIVE_ARRAY_FILLED, NATIVE_ARRAY_SLICE, NATIVE_MATH_MAX_LIST, NATIVE_MATH_MIN_LIST, NATIVE_CALL_THIS_INTRINSIC, NATIVE_SEQUENCE_INTRINSIC, NATIVE_STRING_CODE_POINTS, NATIVE_TEXT_POINTS, NATIVE_TS_ASYNC_INTRINSICS, NATIVE_TS_MAP_INTRINSICS, NATIVE_TS_ERROR_INTRINSICS, NATIVE_TS_SET_INTRINSICS, NATIVE_TS_STRING_INTRINSICS, NATIVE_POW_RUNTIME, NATIVE_LOGICAL_MEMBER_INTRINSIC } from "../features/ts/catalog.ts";
import {
  CLASS_SUPER_BINDING,
  CLASS_THIS_BINDING,
  copyRecordExpression,
  ENV_OUTER_SLOT,
  enterFunction,
  takeTemporaries,
  enterScope,
  innermostRecord,
  resolveBinding,
  type LexicalScope,
  type LexicalState,
  type ScopeBinding,
} from "./lexical-scopes.ts";
import type { ThreadPlan } from "../features/threads/plan.ts";
import { holdExpression, keepExpression, ownershipScope, type OwnershipPlan } from "./ownership.ts";
import { BUILTIN_ERRORS_PRELUDE_FILE, CONSTRUCTOR_OF_FUNCTION, readsLibConstructor } from "./builtin-errors.ts";
import { rememberSourceNode } from "../ir/source-node.ts";
import { sourcePlace } from "../ir/source-place.ts";
let activeLocSourceFile: ts.SourceFile | null = null;

function getLoc(node: ts.Node): { line: number; column: number } | undefined {
  const src = node.getSourceFile() || activeLocSourceFile;
  if (!src) return undefined;
  const { line, character } = src.getLineAndCharacterOfPosition(
    node.getStart(src),
  );
  return rememberSourceNode({ file: src.fileName, line: line + 1, column: character }, node, src);
}

function getErrorLoc(
  node: ts.Node,
  ctx: Pick<LoweringContext, "sourceFile">,
): string {
  const sourceFile = node.getSourceFile() ?? ctx.sourceFile;
  const file = sourceFile?.fileName ?? "<unknown>";
  if (!sourceFile) return `${file}:?:?`;
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(
    node.getStart(sourceFile),
  );
  return `${file}:${line + 1}:${character + 1}`;
}

function unsupportedLoweringError(
  kind: "statement" | "expression",
  node: ts.Node,
  ctx: Pick<LoweringContext, "sourceFile">,
): Error {
  const written = node.getText().replace(/\s+/g, " ");
  const what = kind === "statement" ? "este comando" : "esta expressão";
  return new Error(
    `${what} ainda não é suportad${kind === "statement" ? "o" : "a"} no ts-native: \`${written.length > 60 ? `${written.slice(0, 60)}…` : written}\` (${ts.SyntaxKind[node.kind]}); escreva em passos menores, cada valor na sua \`const\` at ${getErrorLoc(node, ctx)}`,
  );
}

const arithmeticMap: Record<ts.BinaryOperator, ArithmeticOp | undefined> = {
  [ts.SyntaxKind.PlusToken]: "add",
  [ts.SyntaxKind.MinusToken]: "sub",
  [ts.SyntaxKind.AsteriskToken]: "mul",
  [ts.SyntaxKind.SlashToken]: "div",
  [ts.SyntaxKind.PercentToken]: "mod",
  [ts.SyntaxKind.AsteriskAsteriskToken]: "pow",
  [ts.SyntaxKind.LessThanToken]: undefined,
  [ts.SyntaxKind.LessThanEqualsToken]: undefined,
  [ts.SyntaxKind.GreaterThanToken]: undefined,
  [ts.SyntaxKind.GreaterThanEqualsToken]: undefined,
  [ts.SyntaxKind.EqualsEqualsToken]: undefined,
  [ts.SyntaxKind.EqualsEqualsEqualsToken]: undefined,
  [ts.SyntaxKind.ExclamationEqualsToken]: undefined,
  [ts.SyntaxKind.ExclamationEqualsEqualsToken]: undefined,
  [ts.SyntaxKind.AmpersandAmpersandToken]: undefined,
  [ts.SyntaxKind.BarBarToken]: undefined,
  [ts.SyntaxKind.QuestionQuestionToken]: undefined,
  [ts.SyntaxKind.AmpersandToken]: undefined,
  [ts.SyntaxKind.BarToken]: undefined,
  [ts.SyntaxKind.CaretToken]: undefined,
  [ts.SyntaxKind.LessThanLessThanToken]: undefined,
  [ts.SyntaxKind.GreaterThanGreaterThanToken]: undefined,
  [ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken]: undefined,
} as Record<number, ArithmeticOp | undefined>;

const comparisonMap: Record<number, ComparisonOp | undefined> = {
  [ts.SyntaxKind.EqualsEqualsToken]: "eq",
  [ts.SyntaxKind.EqualsEqualsEqualsToken]: "strictEq",
  [ts.SyntaxKind.ExclamationEqualsToken]: "ne",
  [ts.SyntaxKind.ExclamationEqualsEqualsToken]: "strictNe",
  [ts.SyntaxKind.LessThanToken]: "lt",
  [ts.SyntaxKind.LessThanEqualsToken]: "le",
  [ts.SyntaxKind.GreaterThanToken]: "gt",
  [ts.SyntaxKind.GreaterThanEqualsToken]: "ge",
  [ts.SyntaxKind.InKeyword]: "in",
};

const bitwiseMap: Record<number, BitwiseOp | undefined> = {
  [ts.SyntaxKind.AmpersandToken]: "band",
  [ts.SyntaxKind.BarToken]: "bor",
  [ts.SyntaxKind.CaretToken]: "bxor",
  [ts.SyntaxKind.TildeToken]: "bnot",
  [ts.SyntaxKind.LessThanLessThanToken]: "shl",
  [ts.SyntaxKind.GreaterThanGreaterThanToken]: "shr",
  [ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken]: "ushr",
};

const logicalMap: Record<number, LogicalOp | undefined> = {
  [ts.SyntaxKind.AmpersandAmpersandToken]: "and",
  [ts.SyntaxKind.BarBarToken]: "or",
};

const assignMap: Record<number, AssignOp | undefined> = {
  [ts.SyntaxKind.EqualsToken]: "assign",
  [ts.SyntaxKind.PlusEqualsToken]: "addAssign",
  [ts.SyntaxKind.MinusEqualsToken]: "subAssign",
  [ts.SyntaxKind.AsteriskEqualsToken]: "mulAssign",
  [ts.SyntaxKind.SlashEqualsToken]: "divAssign",
  [ts.SyntaxKind.PercentEqualsToken]: "modAssign",
  [ts.SyntaxKind.AsteriskAsteriskEqualsToken]: "powAssign",
  [ts.SyntaxKind.AmpersandEqualsToken]: "bandAssign",
  [ts.SyntaxKind.BarEqualsToken]: "borAssign",
  [ts.SyntaxKind.CaretEqualsToken]: "bxorAssign",
  [ts.SyntaxKind.LessThanLessThanEqualsToken]: "shlAssign",
  [ts.SyntaxKind.GreaterThanGreaterThanEqualsToken]: "shrAssign",
  [ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken]: "ushrAssign",
};

// Identidade do binding que DECLARA a variavel. O conjunto de capturadas era um
// Set<string> de nomes CRUS, global ao programa inteiro: bastava um `const entry`
// capturado por uma arrow em QUALQUER modulo para que todo parametro chamado
// `entry`, em qualquer funcao, fosse tratado como capturado e ganhasse um objeto
// de ambiente alocado no prologo. Medido no app do POS: 36,7% de TODAS as
// alocacoes do quadro (34.381 por reconstrucao) eram ambientes fantasma em
// funcoes sem closure nenhuma — 150 de 155 conferidas.
export function ntscDeclarationKey(node: ts.Node): string {
  return node.getSourceFile().fileName + ":" + String(node.getStart());
}

/**
 * What a `this` keyword binds to: the nearest function that is not an arrow,
 * a class member (method, constructor, accessor, field, static block) or the
 * module. Arrows are transparent, as in JavaScript.
 */
export function thisBindingOwner(node: ts.Node): ts.Node | undefined {
  for (let current: ts.Node | undefined = node.parent; current !== undefined; current = current.parent) {
    if (ts.isArrowFunction(current)) continue;
    if (
      ts.isFunctionDeclaration(current) || ts.isFunctionExpression(current) || ts.isMethodDeclaration(current) ||
      ts.isConstructorDeclaration(current) || ts.isGetAccessorDeclaration(current) ||
      ts.isSetAccessorDeclaration(current) || ts.isPropertyDeclaration(current) ||
      ts.isClassStaticBlockDeclaration(current) || ts.isSourceFile(current)
    ) {
      return current;
    }
  }
  return undefined;
}

/**
 * Functions whose `this` comes from the call (`obj.m()`, `fn.call(t)`, a plain
 * call gives undefined): declarations, function expressions and object-literal
 * methods. Class members keep their instance environment.
 */
export function isCallThisOwner(node: ts.Node): boolean {
  if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) return true;
  return (ts.isMethodDeclaration(node) || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node)) &&
    ts.isObjectLiteralExpression(node.parent);
}

/** Capture key of a function's `this`, read by an arrow nested in it. */
export function thisCaptureKey(owner: ts.Node): string {
  return ntscDeclarationKey(owner) + "#this";
}

/** `function f(this: T, ...)`: the `this` parameter is a type annotation, not a parameter. */
function isThisParameter(parameter: ts.ParameterDeclaration): boolean {
  return ts.isIdentifier(parameter.name) && parameter.name.text === "this";
}

function functionReadsThis(fn: ts.Node): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (node.kind === ts.SyntaxKind.ThisKeyword && thisBindingOwner(node) === fn) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(fn, visit);
  return found;
}

interface CallThisPlan {
  name: string;
  captured: boolean;
  decl: TopLevelStmt;
}

/** The local that holds a function's `this`, read once in its prologue. */
function planCallThis(node: ts.Node, ctx: LoweringContext): CallThisPlan | null {
  if (!isCallThisOwner(node) || !functionReadsThis(node)) return null;
  const name = `__ntsc_this_${ctx.state.nextEnvId++}`;
  return {
    name,
    captured: ctx.state.capturedVars.has(thisCaptureKey(node)),
    decl: {
      kind: "decl",
      name,
      initializer: { kind: "Call", callee: { kind: "Identifier", name: NATIVE_CALL_THIS_INTRINSIC }, args: [] },
    },
  };
}


interface ScopedDeclaration {
  name: string;
  key: string;
}

function isBlockScopedList(list: ts.VariableDeclarationList): boolean {
  return (list.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const | ts.NodeFlags.Using | ts.NodeFlags.AwaitUsing)) !== 0;
}

/** Block-scoped declarations directly in a statement list: `let`/`const`/`using`, classes, functions. */
function blockScopedDeclarations(statements: readonly ts.Statement[], ctx: LoweringContext): ScopedDeclaration[] {
  const out: ScopedDeclaration[] = [];
  for (const statement of statements) {
    if (ts.isVariableStatement(statement) && isBlockScopedList(statement.declarationList)) {
      for (const declaration of statement.declarationList.declarations) {
        out.push(...patternDeclarations(declaration.name, ctx));
      }
    } else if (isNamedDeclaration(statement) && statement.name !== undefined) {
      out.push({ name: renamedText(statement.name, statement.name.text, ctx), key: ntscDeclarationKey(statement.name) });
    }
  }
  return out;
}

/** `var` declarations anywhere in a function body, outside nested functions: they belong to the function. */
function varDeclarations(body: ts.Node, ctx: LoweringContext): ScopedDeclaration[] {
  const out: ScopedDeclaration[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
    if (ts.isVariableDeclarationList(node) && !isBlockScopedList(node)) {
      for (const declaration of node.declarations) out.push(...patternDeclarations(declaration.name, ctx));
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(body, visit);
  return out;
}

function scopeBindings(declarations: readonly ScopedDeclaration[], ctx: LoweringContext): ScopeBinding[] {
  return declarations.map((declaration) => ({
    name: declaration.name,
    captured: ctx.state.capturedVars.has(declaration.key),
  }));
}

/** Names a binding pattern declares, for scopes and captures (`{ a, b: [c] }` → a, c). */
function patternDeclarations(name: ts.BindingName, ctx: LoweringContext): ScopedDeclaration[] {
  if (ts.isIdentifier(name)) return [{ name: renamedText(name, name.text, ctx), key: ntscDeclarationKey(name) }];
  const out: ScopedDeclaration[] = [];
  for (const element of name.elements) {
    if (ts.isOmittedExpression(element)) continue;
    out.push(...patternDeclarations(element.name, ctx));
  }
  return out;
}

type DeclareBinding = (name: string, value: IRNode) => TopLevelStmt[];

function destructureTemp(ctx: LoweringContext): string {
  return `__ntsc_destructure_${ctx.state.nextEnvId++}`;
}

function undefinedTest(value: IRNode): IRNode {
  return { kind: "Binary", op: "strictEq", left: value, right: { kind: "UndefinedLiteral" } };
}

/**
 * `{ a, ...rest }`: a new object, with the layout of the rest's type, that gets what the source has at run time besides the keys the
 * pattern took (`__ntsc_object_rest`). `taken`: those keys, a text or the value of a calculated one.
 */
function objectRest(restName: ts.Node, holder: IRNode, taken: readonly (string | IRNode)[], ctx: LoweringContext): IRNode {
  const mark = "\u0001", isConstant = taken.every((key) => typeof key === "string");
  const text: IRNode = isConstant ? { kind: "StringLiteral", value: taken.length === 0 ? "" : mark + taken.join(mark) + mark } : {
    kind: "TemplateLiteral",
    quasis: [mark, ...taken.map(() => mark)],
    expressions: taken.map((key): IRNode => typeof key === "string" ? { kind: "StringLiteral", value: key } : key),
  };
  const made: IRNode = { kind: "ObjectLiteral", properties: [], objectRest: true, loc: getLoc(restName) };
  return { kind: "Call", callee: { kind: "Identifier", name: isConstant ? "__ntsc_object_rest" : "__ntsc_object_rest_by_name" }, args: [made, holder, text] };
}

/**
 * `{ key }` of a destructuring pattern when `key` is a getter declared outside
 * the standard library (as `obj.key` in propertyAccessor): the read calls it.
 * It was a read by name, `undefined` for a getter (`const { signal } = controller`).
 */
function patternElementRead(property: ts.Symbol | undefined, holder: IRNode, key: string): IRNode {
  const reader = matchReader(property);
  if (reader !== null) return { kind: "Call", callee: { kind: "Identifier", name: reader }, args: [holder] };
  const getter = (property?.declarations ?? []).some((declaration) =>
    ts.isGetAccessorDeclaration(declaration) && !isLiteralAccessor(declaration) && !declaration.getSourceFile().hasNoDefaultLib);
  if (getter) {
    return {
      kind: "Call",
      callee: { kind: "MemberAccess", object: holder, property: "__ntsc_get_" + key, computed: false },
      args: [],
      thisArg: holder,
    };
  }
  return { kind: "MemberAccess", object: holder, property: key, computed: false };
}

type PatternKey = ts.Identifier | ts.StringLiteral | ts.NumericLiteral;

/** What `key` of a pattern reads from `holder`, whose type is `from`: the element of a list, a getter that is called, or a field. */
function patternKeyRead(key: PatternKey, from: ts.Type | undefined, holder: IRNode, ctx: LoweringContext): IRNode {
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  if (checker === undefined || key.pos < 0) return patternElementRead(undefined, holder, key.text);
  const whole = from === undefined ? undefined : checker.getNonNullableType(from);
  // `const { 0: first } = list`: an element has no name to read it by.
  if (ts.isNumericLiteral(key) && whole !== undefined && checker.isArrayLikeType(whole)) {
    return { kind: "MemberAccess", object: holder, property: { kind: "Literal", value: Number(key.text) }, computed: true };
  }
  const property = whole !== undefined ? checker.getPropertyOfType(whole, key.text)
    : ts.isIdentifier(key) ? checker.getPropertySymbolOfDestructuringAssignment(key) : undefined;
  return patternElementRead(property, holder, key.text);
}

/** The read of what a pattern takes, which says where the pattern takes it: a pass asks the checker about it there. */
const takenAt = (taken: ts.Node, read: IRNode): IRNode => read.kind === "MemberAccess" ? { ...read, loc: getLoc(taken) } : read;

/**
 * `const <pattern> = source`: the source is read once (held in a temp), every
 * element once; a default applies when the element is `undefined`, as in JavaScript.
 */
function lowerPatternBinding(pattern: ts.BindingName, source: IRNode, ctx: LoweringContext, declare: DeclareBinding): TopLevelStmt[] {
  if (ts.isIdentifier(pattern)) return declare(renamedText(pattern, pattern.text, ctx), source);
  const temp = destructureTemp(ctx);
  const holder: IRNode = { kind: "Identifier", name: temp };
  // `const [a, ...rest] = "xy"` reads the string's code points.
  const fromString = ts.isArrayBindingPattern(pattern) && nodeIsStringIterable(ctx.checkerByFile?.get(ctx.sourceFile.fileName), pattern);
  const out: TopLevelStmt[] = [{
    kind: "decl",
    name: temp,
    initializer: fromString ? typedCall(NATIVE_STRING_CODE_POINTS, [source], undefined)
      : ts.isArrayBindingPattern(pattern) ? listedValues(pattern, source, ctx, namedElements(pattern.elements)) : source,
  }];
  const element = (binding: ts.BindingElement, access: IRNode): void => {
    if (!binding.initializer) {
      out.push(...lowerPatternBinding(binding.name, access, ctx, declare));
      return;
    }
    const valueTemp = destructureTemp(ctx);
    const value: IRNode = { kind: "Identifier", name: valueTemp };
    out.push({ kind: "decl", name: valueTemp, initializer: access });
    const withDefault: IRNode = {
      kind: "Conditional",
      condition: undefinedTest(value),
      consequent: lowerExpression(binding.initializer, ctx),
      alternate: value,
    };
    out.push(...lowerPatternBinding(binding.name, withDefault, ctx, declare));
  };
  if (ts.isObjectBindingPattern(pattern)) {
    const from = pattern.pos < 0 ? undefined : ctx.checkerByFile?.get(ctx.sourceFile.fileName)?.getTypeAtLocation(pattern);
    const hasRest = pattern.elements.at(-1)?.dotDotDotToken !== undefined, taken: (string | IRNode)[] = [];
    for (const binding of pattern.elements) {
      if (binding.dotDotDotToken) {
        out.push(...lowerPatternBinding(binding.name, objectRest(binding.name, holder, taken, ctx), ctx, declare));
        continue;
      }
      const key = binding.propertyName ?? binding.name;
      if (ts.isComputedPropertyName(key)) {
        const property = hasRest ? heldKey(key.expression, out, ctx) : lowerExpression(key.expression, ctx);
        taken.push(property);
        element(binding, takenAt(binding, { kind: "MemberAccess", object: holder, property, computed: true }));
      } else if (ts.isIdentifier(key) || ts.isStringLiteral(key) || ts.isNumericLiteral(key)) {
        taken.push(key.text);
        element(binding, takenAt(binding, patternKeyRead(key, from, holder, ctx)));
      } else {
        throw unsupportedLoweringError("expression", key, ctx);
      }
    }
    return out;
  }
  pattern.elements.forEach((binding, index) => {
    if (ts.isOmittedExpression(binding)) return;
    if (binding.dotDotDotToken) {
      const rest: IRNode = {
        kind: "Call",
        callee: { kind: "Identifier", name: NATIVE_ARRAY_SLICE },
        args: [holder, { kind: "Literal", value: index }],
      };
      out.push(...lowerPatternBinding(binding.name, rest, ctx, declare));
      return;
    }
    element(binding, { kind: "MemberAccess", object: holder, property: { kind: "Literal", value: index }, computed: true });
  });
  return out;
}

/** A calculated key that is read twice: by its element and by the rest of the pattern. */
function heldKey(key: ts.Expression, out: TopLevelStmt[], ctx: LoweringContext): IRNode {
  const name = destructureTemp(ctx);
  out.push({ kind: "decl", name, initializer: lowerExpression(key, ctx) });
  return { kind: "Identifier", name };
}

/** `[a, b] = [b, a]`, `({ x, y: z = 1 } = o)`: the same reads, written to existing targets. */
function lowerAssignmentPattern(target: ts.Expression, source: IRNode, ctx: LoweringContext): TopLevelStmt[] {
  while (ts.isParenthesizedExpression(target)) target = target.expression;
  if (!ts.isObjectLiteralExpression(target) && !ts.isArrayLiteralExpression(target)) {
    const place = lowerAssignmentTarget(target, ctx);
    if (ctx.freezing?.has(ctx.sourceFile.fileName) !== true || ts.isIdentifier(target) || place.kind !== "MemberAccess") {
      return [{ kind: "expr", ir: { kind: "Assignment", op: "assign", target: place, value: source } }];
    }
    const holder: IRIdentifier = { kind: "Identifier", name: destructureTemp(ctx) };
    return [
      { kind: "decl", name: holder.name, initializer: place.object },
      { kind: "expr", ir: { kind: "Assignment", op: "assign", target: { ...place, object: holder }, value: frozenWrite({ ...holder }, source, getLoc(target)) } },
    ];
  }
  const temp = destructureTemp(ctx);
  const holder: IRNode = { kind: "Identifier", name: temp };
  // The value's type: the right side of `pattern = value`, or null in a nested pattern.
  const sourceTypeNode = assignedToPattern(target);
  const out: TopLevelStmt[] = [{
    kind: "decl",
    name: temp,
    initializer: !ts.isArrayLiteralExpression(target) ? source
      : sourceTypeNode !== null && nodeIsStringIterable(ctx.checkerByFile?.get(ctx.sourceFile.fileName), sourceTypeNode) ? typedCall(NATIVE_STRING_CODE_POINTS, [source], undefined)
      : listedValues(sourceTypeNode ?? target, source, ctx, namedElements(target.elements)),
  }];
  const element = (elementTarget: ts.Expression, access: IRNode, initializer: ts.Expression | undefined): void => {
    if (initializer === undefined && ts.isBinaryExpression(elementTarget) &&
      elementTarget.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      initializer = elementTarget.right;
      elementTarget = elementTarget.left;
    }
    if (initializer === undefined) {
      out.push(...lowerAssignmentPattern(elementTarget, access, ctx));
      return;
    }
    const valueTemp = destructureTemp(ctx);
    const value: IRNode = { kind: "Identifier", name: valueTemp };
    out.push({ kind: "decl", name: valueTemp, initializer: access });
    out.push(...lowerAssignmentPattern(elementTarget, {
      kind: "Conditional",
      condition: undefinedTest(value),
      consequent: lowerExpression(initializer, ctx),
      alternate: value,
    }, ctx));
  };
  if (ts.isObjectLiteralExpression(target)) {
    const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName), from = checker === undefined ? undefined : assignmentPatternType(target, checker);
    const last = target.properties.at(-1), hasRest = last !== undefined && ts.isSpreadAssignment(last), taken: (string | IRNode)[] = [];
    for (const property of target.properties) {
      if (ts.isShorthandPropertyAssignment(property)) {
        taken.push(property.name.text);
        element(property.name, takenAt(property, patternKeyRead(property.name, from, holder, ctx)),
          property.objectAssignmentInitializer);
      } else if (ts.isPropertyAssignment(property)) {
        const key = property.name;
        if (ts.isComputedPropertyName(key)) {
          const calculated = hasRest ? heldKey(key.expression, out, ctx) : lowerExpression(key.expression, ctx);
          taken.push(calculated);
          element(property.initializer, takenAt(property, { kind: "MemberAccess", object: holder, property: calculated, computed: true }), undefined);
        } else if (ts.isIdentifier(key) || ts.isStringLiteral(key) || ts.isNumericLiteral(key)) {
          taken.push(key.text);
          element(property.initializer, takenAt(property, patternKeyRead(key, from, holder, ctx)), undefined);
        } else {
          throw unsupportedLoweringError("expression", key, ctx);
        }
      } else if (ts.isSpreadAssignment(property)) {
        out.push(...lowerAssignmentPattern(property.expression, objectRest(property.expression, holder, taken, ctx), ctx));
      } else {
        throw unsupportedLoweringError("expression", property, ctx);
      }
    }
    return out;
  }
  target.elements.forEach((elementTarget, index) => {
    if (ts.isOmittedExpression(elementTarget)) return;
    if (ts.isSpreadElement(elementTarget)) {
      out.push(...lowerAssignmentPattern(elementTarget.expression, {
        kind: "Call",
        callee: { kind: "Identifier", name: NATIVE_ARRAY_SLICE },
        args: [holder, { kind: "Literal", value: index }],
      }, ctx));
      return;
    }
    element(elementTarget, { kind: "MemberAccess", object: holder, property: { kind: "Literal", value: index }, computed: true }, undefined);
  });
  return out;
}

/** The target of `x = v`: a binding (its record slot when captured), `o.p` or `o[k]`. */
/**
 * What is between the brackets. A number is the place in a list; in an object whose type has fields and no index (`{ 1: "a" }`), it is the name of a field,
 * and goes as text.
 */
function lowerElementKey(node: ts.ElementAccessExpression, ctx: LoweringContext): IRNode {
  const { argumentExpression: key } = node, lowered = lowerExpression(key, ctx), checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  if (checker === undefined || node.pos < 0 || (checker.getTypeAtLocation(key).flags & ts.TypeFlags.NumberLike) === 0 && !isNumberUnion(checker.getTypeAtLocation(key))) return lowered;
  const holder = checker.getNonNullableType(checker.getTypeAtLocation(node.expression)), parts = holder.isUnion() ? holder.types : [holder];
  // `Rpc[1]`, the name of a number, has an index for the checker, but an enumeration is an object.
  const isList = (part: ts.Type): boolean => checker.getIndexTypeOfType(part, ts.IndexKind.Number) !== undefined && ((part.symbol?.flags ?? 0) & ts.SymbolFlags.Enum) === 0;
  // A type without fields says nothing about what the value is: `unknown[]` is `{}` to the checker inside a runtime, which has no lib.
  if (parts.some((part) => (part.flags & ts.TypeFlags.Object) === 0 || isList(part) || checker.getPropertiesOfType(part).length === 0)) return lowered;
  const constant = ts.isNumericLiteral(key) ? Number(key.text) : constantValue(key, checker), loc = getLoc(key);
  return constant !== undefined ? { kind: "StringLiteral", value: String(constant), loc } : { kind: "TemplateLiteral", quasis: ["", ""], expressions: [lowered], loc };
}

function isNumberUnion(type: ts.Type): boolean {
  return type.isUnion() && type.types.every((one) => (one.flags & ts.TypeFlags.NumberLike) !== 0);
}

function lowerAssignmentTarget(left: ts.Expression, ctx: LoweringContext): IRIdentifier | IRMemberAccess {
  // `a[i]!` and `(a.x)` name the same place as `a[i]` and `a.x`.
  if (ts.isNonNullExpression(left) || ts.isParenthesizedExpression(left)) return lowerAssignmentTarget(left.expression, ctx);
  if (ts.isIdentifier(left)) {
    const resolved = bindingReference(renamedText(left, left.text, ctx), ctx, getLoc(left));
    if (resolved.kind !== "Identifier" && resolved.kind !== "MemberAccess") throw unsupportedLoweringError("expression", left, ctx);
    return resolved;
  }
  if (ts.isPropertyAccessExpression(left)) {
    return { kind: "MemberAccess", object: lowerExpression(left.expression, ctx), property: memberNameKey(left.name), computed: false, loc: getLoc(left) };
  }
  if (ts.isElementAccessExpression(left) && left.argumentExpression) {
    return {
      kind: "MemberAccess",
      object: lowerExpression(left.expression, ctx),
      property: lowerElementKey(left, ctx),
      computed: true,
      loc: getLoc(left),
    };
  }
  throw unsupportedLoweringError("expression", left, ctx);
}

/** `[a, b] = ...` / `({ a } = ...)` as a statement. */
function destructuringAssignment(expression: ts.Expression): ts.BinaryExpression | null {
  while (ts.isParenthesizedExpression(expression)) expression = expression.expression;
  if (!ts.isBinaryExpression(expression) || expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return null;
  const left = expression.left;
  return ts.isObjectLiteralExpression(left) || ts.isArrayLiteralExpression(left) ? expression : null;
}

/**
 * A block: its declarations get a scope, and an environment record when a
 * closure captures one of them — created every time the block is entered, so a
 * loop body gets fresh bindings per iteration.
 */
function lowerBlockScope(
  statements: readonly ts.Statement[],
  ctx: LoweringContext,
  extra: readonly ScopeBinding[] = [],
  prefix?: (blockCtx: LoweringContext) => TopLevelStmt[],
  around: (blockCtx: LoweringContext, body: TopLevelStmt[]) => TopLevelStmt[] = (_, body) => body,
): TopLevelStmt[] {
  const entered = enterScope(
    ctx.lexical,
    [...extra, ...scopeBindings(blockScopedDeclarations(statements, ctx), ctx)],
    () => `__env_block_${ctx.state.nextEnvId++}`,
  );
  const blockCtx: LoweringContext = { ...ctx, lexical: entered.state };
  return [...entered.prologue, ...(prefix ? prefix(blockCtx) : []), ...around(blockCtx, lowerFunctionBodyStatements(statements, blockCtx))];
}

/** O tipo declarado da variavel e, pelo checker, `number`, `boolean` ou `string` (nada de uniao, `any` ou `unknown`): marca o `decl` correspondente. */
function markTypedDecl(stmts: TopLevelStmt[], declaration: ts.VariableDeclaration, name: string, ctx: LoweringContext): TopLevelStmt[] {
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  if (!checker || declaration.name.pos < 0) return stmts;
  const type = checker.getTypeAtLocation(declaration.name), isBoolean = (type.flags & ts.TypeFlags.BooleanLike) !== 0;
  if (type.isUnion() && !isBoolean) return stmts;
  const fact = isBoolean ? { booleanTyped: true as const } : (type.flags & ts.TypeFlags.NumberLike) !== 0
    ? { numberTyped: true as const }
    : (type.flags & ts.TypeFlags.StringLike) !== 0 ? { stringTyped: true as const } : undefined;
  if (fact === undefined) return stmts;
  return stmts.map((stmt) => (stmt.kind === "decl" && stmt.name === name ? { ...stmt, ...fact } : stmt));
}

/** `let x = v` / a hoisted local function: a record slot when captured, a local otherwise. */
function bindingDeclaration(name: string, initializer: IRNode | null, ctx: LoweringContext): TopLevelStmt[] {
  const resolved = resolveBinding(ctx.lexical, name);
  if (resolved.kind === "captured") {
    // The record starts with `undefined` in the slot: a declaration without a value leaves it.
    if (initializer === null) return [];
    return [{ kind: "expr", ir: { kind: "Assignment", op: "assign", target: resolved.access, value: initializer } }];
  }
  return [{ kind: "decl", name, initializer: initializer ?? { kind: "UndefinedLiteral" } }];
}

/** A read of `name`: its record slot when captured, the identifier otherwise. */
function bindingReference(name: string, ctx: LoweringContext, loc: SourceLoc | undefined): IRNode {
  const resolved = resolveBinding(ctx.lexical, name);
  if (resolved.kind === "captured") return { ...resolved.access, loc };
  return { kind: "Identifier", name, loc };
}

function getTemplateParts(
  node: ts.TemplateLiteral,
): { cooked: string[]; raw: string[]; expressions: ts.Expression[] } {
  if (ts.isNoSubstitutionTemplateLiteral(node)) {
    return {
      cooked: [node.text],
      raw: [node.rawText ?? node.text],
      expressions: [],
    };
  }

  const cooked: string[] = [node.head.text];
  const raw: string[] = [node.head.rawText ?? node.head.text];
  const expressions: ts.Expression[] = [];
  for (const span of node.templateSpans) {
    expressions.push(span.expression);
    cooked.push(span.literal.text);
    raw.push(span.literal.rawText ?? span.literal.text);
  }
  return { cooked, raw, expressions };
}

/** Whether the body of the function stops and goes on, and for whom. */
function suspension(node: ts.FunctionLikeDeclaration): Pick<IRFunctionDeclaration, "isAsync" | "generator"> {
  return node.asteriskToken !== undefined ? { isAsync: true, generator: hasModifier(node, ts.SyntaxKind.AsyncKeyword) ? "async" : "sync" } : { isAsync: hasModifier(node, ts.SyntaxKind.AsyncKeyword) };
}

/** After what the parameters of a generator evaluate, which happens at the call: the rest waits for the first `next()`. */
function generatorStart(node: ts.FunctionLikeDeclaration): TopLevelStmt[] {
  if (node.asteriskToken === undefined || node.parameters.every((one) => one.initializer === undefined && ts.isIdentifier(one.name))) return [];
  return [{ kind: "expr", ir: { kind: "AwaitExpression", operand: { kind: "UndefinedLiteral" }, yields: "start" } }];
}

export interface LoweringState {
  nextArrowId: number;
  nextEnvId: number;
  nextClassId: number;
  /** Ids of lowered functions (0 is the module's top-level code). */
  nextFunctionId?: number;
  capturedVars: Set<string>;
  /**
   * Set for a program that changes while it runs (`src/live`): the number of a function or class without a name of its own at
   * the top level. The one it had before keeps its number, and is the same function for whoever still has it.
   */
  numberOf?: (node: ts.Node, lexical: LexicalState, next: () => number) => number;
  /** The function that throws for each C function that gave no text (`noForeignText`). */
  noForeignText?: Map<string, string>;
}

/** The number in the name of a function that the source gives no name of its own at the top level. */
function functionNumber(node: ts.Node, ctx: LoweringContext): number {
  const next = (): number => ctx.state.nextArrowId++;
  return ctx.state.numberOf?.(node, ctx.lexical, next) ?? next();
}

function nextFunctionId(ctx: LoweringContext): number {
  const id = ctx.state.nextFunctionId ?? 1;
  ctx.state.nextFunctionId = id + 1;
  return id;
}

/** Nome final de um identificador, aplicando o plano de renomeacao por colisao. */
function renamedText(node: ts.Node, text: string, ctx: Pick<LoweringContext, "sourceFile" | "topLevelRenames">): string {
  const plan = ctx.topLevelRenames;
  if (!plan || plan.size === 0) return text;
  const sourceFile = node.getSourceFile() ?? ctx.sourceFile;
  if (!sourceFile) return text;
  return plan.get(`${sourceFile.fileName}:${node.getStart(sourceFile)}`) ?? text;
}

/**
 * `ns.Member` where `ns` is the default or namespace import of a native module
 * whose runtime exports `Member`: the runtime binding's name.
 */
function nativeModuleMemberRuntimeName(node: ts.PropertyAccessExpression, ctx: LoweringContext): string | null {
  if (!ctx.nativeExports || !ts.isIdentifier(node.expression)) return null;
  const checker = ctx.checkerByFile?.get(node.getSourceFile().fileName);
  const declaration = checker?.getSymbolAtLocation(node.expression)?.declarations?.[0];
  if (!declaration) return null;
  const importDeclaration = ts.isImportClause(declaration)
    ? declaration.parent
    : ts.isNamespaceImport(declaration)
      ? declaration.parent.parent
      : undefined;
  if (!importDeclaration || !ts.isImportDeclaration(importDeclaration) || !ts.isStringLiteral(importDeclaration.moduleSpecifier)) {
    return null;
  }
  const specifier = importDeclaration.moduleSpecifier.text;
  if (!specifier.startsWith("native:")) return null;
  return ctx.nativeExports.get(specifier)?.get(node.name.text) ?? null;
}

export interface LoweringContext {
  sourceFile: ts.SourceFile;
  /** Exported name -> runtime name of each native module's runtime (for `new ns.Class()`). */
  nativeExports?: ReadonlyMap<string, ReadonlyMap<string, string>>;
  /** Validated top-level `abi.c(fn)` declarations and registration statements. */
  nativeAbiCFunctionKeys?: ReadonlySet<string>;
  nativeAbiRegistrationSites?: ReadonlySet<string>;
  /** Checkers owned by each original program; synthetic preludes have no entry. */
  checkerByFile?: ReadonlyMap<string, ts.TypeChecker>;
  /**
   * Renomeacao de simbolo de topo que COLIDE entre modulos, por posicao exata
   * (`${arquivo}:${inicio}`). Vazio no caminho normal — so colisao entra aqui.
   * Ver pipeline/diagnostics.ts (planTopLevelSymbolRenames).
   */
  topLevelRenames?: Map<string, string>;
  /** The modules that run after an `await` outside of every function (`pipeline/module-await.ts`), by file name. */
  waitingModules?: ReadonlyMap<string, WaitingModule>;
  /** The program writes a `[Symbol.iterator]`: see `own-iterator.ts`. */
  ownIterators?: boolean;
  hoistedFunctions: TopLevelStmt[];
  state: LoweringState;
  scopes: Set<string>[]; // Stack of maps for each function: name -> isCaptured
  /** Lexical scopes and environment records (see `lexical-scopes.ts`). */
  lexical: LexicalState;
  currentClassName: string | null;
  currentClassThisName: string | null;
  currentClassSuperName: string | null;
  /** What is before a `?.`, already evaluated and not nullish: how the rest of its chain reads it (`lowerOptionalChain`). */
  chainBases?: Map<ts.Node, IRNode>;
  /** The sources of a program that calls `Object.freeze`: their writes ask first (`frozen-writes.ts`). */
  freezing?: ReadonlySet<string>;
  /** The writes being lowered now with their question already made. */
  asking?: Set<ts.Node>;
  /** The statements and the members of classes that the program does not reach (`pipeline/unreached-members.ts`). */
  unreached?: ReadonlySet<ts.Node>;
  /** Values that a scope gives back when it ends (see `ownership.ts`), and the ones being lowered now. */
  ownership?: OwnershipPlan;
  /** The functions that go to other threads (features/threads/plan.ts). */
  threads?: ThreadPlan;
  holding?: Set<ts.Node>;
  /** Local holding the `this` of the enclosing call-bound function (arrows inherit it). */
  currentThisName?: string | null;
}


function lowerClassEnvAccess(
  property: "this" | "super" | "outer",
  locNode: ts.Node,
): IRMemberAccess {
  return {
    kind: "MemberAccess",
    object: { kind: "Identifier", name: "_env", loc: getLoc(locNode) },
    property,
    computed: false,
    loc: getLoc(locNode),
  };
}

/**
 * `this`/`super` of a class member, through the lexical chain: `_env.this` in the
 * member itself, `_env.outer.this` from an arrow inside a member with its own record.
 */
function lowerClassBinding(
  binding: string,
  property: "this" | "super",
  locNode: ts.Node,
  ctx: LoweringContext,
): IRNode {
  const resolved = resolveBinding(ctx.lexical, binding);
  if (resolved.kind === "captured") return { ...resolved.access, loc: getLoc(locNode) };
  return lowerClassEnvAccess(property, locNode);
}

function withClassLoweringContext<T>(
  ctx: LoweringContext,
  params: {
    className: string | null;
    thisName: string;
    superName: string | null;
  },
  fn: () => T,
): T {
  const oldClassName = ctx.currentClassName;
  const oldThisName = ctx.currentClassThisName;
  const oldSuperName = ctx.currentClassSuperName;
  ctx.currentClassName = params.className;
  ctx.currentClassThisName = params.thisName;
  ctx.currentClassSuperName = params.superName;
  try {
    return fn();
  } finally {
    ctx.currentClassName = oldClassName;
    ctx.currentClassThisName = oldThisName;
    ctx.currentClassSuperName = oldSuperName;
  }
}

/** A key as part of the name of a function in the assembly, which takes only letters, digits and `_`. */
function keyInSymbol(key: string, index: number): string {
  return /^\w+$/.test(key) ? key : `${key.replace(/\W/g, "_")}_at${index}`;
}

/** The text of the name of a member, which the program knows while it compiles. */
function memberKey(member: ts.ClassElement | ts.ObjectLiteralElement, ctx: LoweringContext): string {
  const { name } = member;
  const key = name === undefined ? null : ts.isPrivateIdentifier(name) ? memberNameKey(name) : propertyKeyText(name, ctx.checkerByFile?.get(ctx.sourceFile.fileName));
  if (key === null) throw unsupportedLoweringError("expression", member, ctx);
  return key;
}

/** The slot that `#x in value` looks for: an accessor has the one of its method. */
function declaredSlotKey(name: ts.PrivateIdentifier, ctx: LoweringContext): string {
  const member = privateNameOwner(name)?.members.find((one) => one.name !== undefined && ts.isPrivateIdentifier(one.name) && one.name.text === name.text);
  return member !== undefined && ts.isAccessor(member) ? accessorMethodKey(member, ctx) : memberNameKey(name);
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return ts.getModifiers(node)?.some((m) => m.kind === kind) ?? false;
}

function lowerClassMethodClosure(
  member: ts.MethodDeclaration | ts.ConstructorDeclaration | ts.AccessorDeclaration,
  name: string,
  ctx: LoweringContext,
  params: {
    className: string | null;
    thisName: string;
    superName: string | null;
  },
): IRNode {
  return withClassLoweringContext(ctx, params, () =>
    lowerFunction(member, name, ctx)
  );
}

function isClassGeneratedFunctionName(name: string): boolean {
  return (
    name.startsWith("__class_method_") ||
    name.startsWith("__class_ctor_") ||
    name.startsWith("__class_field_init_")
  );
}

/** The environment a class member closure gets: the innermost record around the class. */
function getClosureEnvNode(ctx: LoweringContext): IRNode {
  return innermostRecord(ctx.lexical);
}

function lowerClassFieldInitializer(
  initializer: ts.Expression | undefined,
  ctx: LoweringContext,
  params: {
    className: string | null;
    thisName: string;
    superName: string | null;
  },
  locNode: ts.Node,
): { value: IRNode; temporaries: TopLevelStmt[] } {
  if (!initializer) {
    return { value: { kind: "UndefinedLiteral", loc: getLoc(locNode) }, temporaries: [] };
  }
  // A field initializer runs inside a class member (the constructor or its
  // thunk), with the member's bound `{ this, super, outer }` environment.
  const fieldCtx: LoweringContext = {
    ...ctx,
    lexical: enterFunction(ctx.lexical, nextFunctionId(ctx), true),
    currentThisName: null,
  };
  const value = withClassLoweringContext(fieldCtx, params, () => lowerExpression(initializer, fieldCtx));
  return { value, temporaries: takeTemporaries(fieldCtx.lexical) };
}

function lowerClassFieldInitializerThunk(
  initializer: ts.Expression | undefined,
  generatedName: string,
  ctx: LoweringContext,
  params: {
    className: string | null;
    thisName: string;
    superName: string | null;
  },
  locNode: ts.Node,
): IRNode {
  const { value, temporaries } = lowerClassFieldInitializer(initializer, ctx, params, locNode);
  return classStep(generatedName, [...temporaries, { kind: "return", value, loc: getLoc(locNode) }], ctx, locNode);
}

/** `static { ... }`: runs in its turn among the static fields, with the class as `this`, and gives nothing. */
function lowerClassStaticBlock(
  block: ts.ClassStaticBlockDeclaration,
  generatedName: string,
  ctx: LoweringContext,
  params: { className: string | null; thisName: string; superName: string | null },
): IRNode {
  return withClassLoweringContext(ctx, params, () => {
    const { bodyCtx, prologue } = enterFunctionScope(block, generatedName, ctx, [], [], null);
    const body = lowerFunctionBodyStatements(block.body.statements, bodyCtx);
    return classStep(generatedName, [...takeTemporaries(bodyCtx.lexical), ...prologue, ...body], ctx, block);
  });
}

/** A step of the making of a class: a function of its own, that the emitter calls in the order of `__staticMembers`. */
function classStep(generatedName: string, body: TopLevelStmt[], ctx: LoweringContext, locNode: ts.Node): IRNode {
  const loc = getLoc(locNode);
  ctx.hoistedFunctions.push({ kind: "function", name: generatedName, params: [], paramTypes: [], body, loc });
  return { kind: "Closure", functionName: generatedName, environment: getClosureEnvNode(ctx), loc };
}

function classStepMetadata(step: IRNode, locNode: ts.Node): IRNode {
  const loc = getLoc(locNode);
  return { kind: "ObjectLiteral", loc, properties: [
    { key: "kind", value: { kind: "StringLiteral", value: "block", loc } },
    { key: "initializer", value: step },
  ] };
}

/** Whether the static fields and blocks may read the class by its name, themselves or by what they call. */
function readsOwnNameWhileMade(node: ts.ClassDeclaration): boolean {
  const name = node.name?.text;
  if (name === undefined) return false;
  const runs = (code: ts.Node): boolean => {
    if (ts.isFunctionLike(code)) return false;
    return ts.isCallExpression(code) || ts.isNewExpression(code) || ts.isPropertyAccessExpression(code) || ts.isElementAccessExpression(code) ||
      ts.isTaggedTemplateExpression(code) || (ts.isIdentifier(code) && code.text === name) || ts.forEachChild(code, runs) === true;
  };
  const names = (code: ts.Node): boolean => !ts.isTypeNode(code) && ((ts.isIdentifier(code) && code.text === name &&
    !(ts.isPropertyAccessExpression(code.parent) && code.parent.name === code)) || ts.forEachChild(code, names) === true);
  const steps = node.members.some((member) => ts.isClassStaticBlockDeclaration(member) ? runs(member.body)
    : ts.isPropertyDeclaration(member) && hasModifier(member, ts.SyntaxKind.StaticKeyword) && member.initializer !== undefined && runs(member.initializer));
  return steps && node.members.some(names);
}

/**
 * A class has its name inside its body before its first static field: `static readonly RED = new Color("red")`. The variable gets the class only
 * when the whole of it is made, so it is given before: by the emitter for one that is read as a variable (`__self`), by a first step for one in a record.
 */
function lowerClassOwnName(node: ts.ClassLikeDeclarationBase, generatedName: string, ctx: LoweringContext): { self: IRNode | null; step: IRNode | null } {
  if (!ts.isClassDeclaration(node) || node.name === undefined || !readsOwnNameWhileMade(node)) return { self: null, step: null };
  const name = renamedText(node.name, node.name.text, ctx), loc = getLoc(node.name);
  const outside = bindingReference(name, ctx, loc);
  if (outside.kind === "Identifier") return { self: outside, step: null };
  const target = bindingReference(name, { ...ctx, lexical: enterFunction(ctx.lexical, nextFunctionId(ctx), true) }, loc);
  if (target.kind !== "MemberAccess") return { self: null, step: null };
  const store: TopLevelStmt = { kind: "expr", ir: { kind: "Assignment", op: "assign", target, value: lowerClassEnvAccess("this", node.name), loc } };
  return { self: null, step: classStepMetadata(classStep(generatedName, [store], ctx, node.name), node.name) };
}

function buildInstanceFieldAssignment(
  key: string,
  value: IRNode,
  locNode: ts.Node,
): TopLevelStmt {
  return {
    kind: "expr",
    ir: {
      kind: "Assignment",
      op: "assign",
      target: {
        kind: "MemberAccess",
        object: lowerClassEnvAccess("this", locNode),
        property: key,
        computed: false,
        loc: getLoc(locNode),
      },
      value,
      loc: getLoc(locNode),
    },
  };
}

function isDerivedClass(node: ts.ClassLikeDeclarationBase): boolean {
  return node.heritageClauses?.some((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword) === true;
}

/** `constructor(readonly name: string)`: a field that gets the argument, from where the constructor keeps it: a closure may have moved it to a record. */
function lowerParameterProperties(node: ts.ConstructorDeclaration, ctx: LoweringContext): TopLevelStmt[] {
  // What `super()` froze takes no field.
  const asks = ctx.freezing?.has(ctx.sourceFile.fileName) === true && node.parent.heritageClauses?.some((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword) === true;
  return node.parameters.flatMap((parameter) => {
    if (!ts.isParameterPropertyDeclaration(parameter, node) || !ts.isIdentifier(parameter.name)) return [];
    const { text } = parameter.name, value = bindingReference(text, ctx, getLoc(parameter.name));
    return [buildInstanceFieldAssignment(text, asks ? frozenWrite(lowerClassEnvAccess("this", parameter), value, getLoc(parameter)) : value, parameter)];
  });
}

/** The constructor of a derived class has no `this` before `super(...)`. */
function afterSuperCall(body: TopLevelStmt[], fields: TopLevelStmt[]): TopLevelStmt[] {
  const at = body.findIndex(isLoweredDirectSuperCall) + 1;
  return [...body.slice(0, at), ...fields, ...body.slice(at)];
}

function isLoweredDirectSuperCall(stmt: TopLevelStmt): boolean {
  if (stmt.kind !== "expr" || stmt.ir.kind !== "Call") return false;
  return (
    stmt.ir.callee.kind === "MemberAccess" &&
    stmt.ir.callee.object.kind === "Identifier" &&
    stmt.ir.callee.object.name === "_env" &&
    stmt.ir.callee.property === "super"
  );
}

function patchClassConstructorBody(
  ctx: LoweringContext,
  ctorName: string,
  fieldInitializers: TopLevelStmt[],
  hasExtends: boolean,
): void {
  if (fieldInitializers.length === 0) return;
  const stmt = ctx.hoistedFunctions.find(
    (candidate): candidate is Extract<TopLevelStmt, { kind: "function" }> =>
      candidate.kind === "function" && candidate.name === ctorName,
  );
  if (!stmt) return;
  if (!hasExtends) {
    stmt.body = [...fieldInitializers, ...stmt.body];
    return;
  }
  stmt.body = afterSuperCall(stmt.body, fieldInitializers);
}

function synthesizeDefaultClassConstructor(
  generatedName: string,
  ctx: LoweringContext,
  params: {
    className: string | null;
    thisName: string;
    superName: string | null;
  },
  fieldInitializers: TopLevelStmt[],
  locNode: ts.Node,
): IRNode {
  const body: TopLevelStmt[] = [];
  // A derived class without a constructor has `constructor(...args) { super(...args); }`.
  const argsName = `__ntsc_ctor_args_${ctx.state.nextEnvId++}`;
  if (params.superName) {
    body.push({
      kind: "expr",
      ir: {
        kind: "Call",
        callee: lowerClassEnvAccess("super", locNode),
        args: [{ kind: "Identifier", name: argsName, loc: getLoc(locNode) }],
        spreadArgs: true,
        loc: getLoc(locNode),
      },
    });
  }
  body.push(...fieldInitializers);
  ctx.hoistedFunctions.push({
    kind: "function",
    name: generatedName,
    params: params.superName ? [argsName] : [],
    paramTypes: params.superName ? ["array"] : [],
    ...(params.superName ? { restIndex: 0 } : {}),
    body,
    loc: getLoc(locNode),
  });
  return {
    kind: "Closure",
    functionName: generatedName,
    environment: getClosureEnvNode(ctx),
    loc: getLoc(locNode),
  };
}

function lowerClassMemberMetadata(
  member: ts.ClassElement,
  ctx: LoweringContext,
  params: {
    className: string | null;
    thisName: string;
    superName: string | null;
  },
  runtimeValue: IRNode | null,
  keyOverride?: string,
): IRNode {
  const runtimeKey = keyOverride ?? (ts.isConstructorDeclaration(member) ? "__unknown" : memberKey(member, ctx));
  const kind = ts.isMethodDeclaration(member) || ts.isGetAccessorDeclaration(member) || ts.isSetAccessorDeclaration(member)
    ? "method"
    : ts.isConstructorDeclaration(member)
      ? "constructor"
      : ts.isPropertyDeclaration(member)
        ? "field"
        : "unsupported";
  const properties: Array<{ key: string; value: IRNode }> = [
    { key: "name", value: { kind: "StringLiteral", value: runtimeKey, loc: getLoc(member) } },
    { key: "kind", value: { kind: "StringLiteral", value: kind, loc: getLoc(member) } },
    { key: "static", value: { kind: "BooleanLiteral", value: hasModifier(member, ts.SyntaxKind.StaticKeyword), loc: getLoc(member) } },
  ];
  if (ts.isPropertyDeclaration(member) && runtimeValue) {
    properties.push({ key: "initializer", value: runtimeValue });
  } else if (runtimeValue) {
    properties.push({ key: "value", value: runtimeValue });
  }
  return { kind: "ObjectLiteral", properties, loc: getLoc(member) };
}

function lowerClassLike(
  node: ts.ClassLikeDeclarationBase,
  ctx: LoweringContext,
): IRNode {
  const nextClass = (): number => ctx.state.nextClassId++, classId = ctx.state.numberOf?.(node, ctx.lexical, nextClass) ?? nextClass();
  const className = node.name?.text ?? null;
  const safeName = className ?? `anon_${classId}`;
  const thisName = `__class_this_${classId}`;
  const hasExtends = isDerivedClass(node);
  const superName = hasExtends ? `__class_super_${classId}` : null;
  const extendsClause = node.heritageClauses?.find(
    (clause) => clause.token === ts.SyntaxKind.ExtendsKeyword,
  );
  const extendsSource = extendsClause?.types[0]?.expression;
  // `extends TypeError`: the base class of the built-in error prelude (builtin-errors.ts).
  const extendedBuiltinError = extendsSource ? builtinErrorConstructor(extendsSource, ctx) : null;
  const extendsExpr: IRNode = extendedBuiltinError !== null
    ? { kind: "Identifier", name: builtinErrorBaseClass(extendedBuiltinError), loc: getLoc(extendsSource!) }
    : extendsSource
      ? lowerClassName(extendsSource, ctx)
      : ({ kind: "NullLiteral", loc: getLoc(node) } satisfies IRNode);

  const prototypeProperties: Array<{ key: string; value: IRNode }> = [];
  const instanceMembers: IRNode[] = [];
  const staticMembers: IRNode[] = [];
  const instanceFieldInitializers: TopLevelStmt[] = [];
  // In a derived class they exist after `super()`, with the fields; in any other, `lowerFunction` puts them after the defaults.
  let sawConstructor = false;
  let explicitConstructorName: string | null = null;
  let constructorValue: IRNode = { kind: "NullLiteral", loc: getLoc(node) };

  const ownName = lowerClassOwnName(node, `__class_field_init_${safeName}_own_name_${classId}`, ctx);
  if (ownName.step !== null) staticMembers.push(ownName.step);

  for (const [memberIndex, member] of node.members.entries()) {
    if (ctx.unreached?.has(member) === true) continue;
    if (ts.isClassStaticBlockDeclaration(member)) {
      if (member.body.statements.length === 0) continue;
      staticMembers.push(classStepMetadata(lowerClassStaticBlock(member, `__class_field_init_${safeName}_block_${memberIndex}_${classId}`, ctx, { className, thisName, superName }), member));
      continue;
    }
    // Only a type: the class that extends this one has it.
    if (ts.canHaveModifiers(member) && hasModifier(member, ts.SyntaxKind.AbstractKeyword)) continue;
    if (ts.isGetAccessorDeclaration(member) || ts.isSetAccessorDeclaration(member)) {
      // `get x()` / `set x(v)`: methods `__ntsc_get_x` / `__ntsc_set_x`; a property
      // access the checker resolves to the accessor calls them (lowerAccessorRead).
      const accessorKey = accessorMethodKey(member, ctx);
      const isStatic = hasModifier(member, ts.SyntaxKind.StaticKeyword);
      const accessorName = `__class_method_${safeName}_${isStatic ? "static_" : ""}${keyInSymbol(accessorKey, memberIndex)}_${classId}`;
      const accessorValue = lowerClassMethodClosure(member, accessorName, ctx, { className, thisName, superName });
      if (!isStatic) prototypeProperties.push({ key: accessorKey, value: accessorValue });
      const accessorMetadata = lowerClassMemberMetadata(member, ctx, { className, thisName, superName }, accessorValue, accessorKey);
      if (isStatic) staticMembers.push(accessorMetadata);
      else instanceMembers.push(accessorMetadata);
      continue;
    }
    if (
      !ts.isConstructorDeclaration(member) &&
      !ts.isMethodDeclaration(member) &&
      !ts.isPropertyDeclaration(member)
    ) {
      continue;
    }
    // An overload signature and a `declare` field are only types: nothing of them runs.
    if (ts.isMethodDeclaration(member) ? member.body === undefined : hasModifier(member, ts.SyntaxKind.DeclareKeyword)) continue;
    const runtimeKey = ts.isConstructorDeclaration(member) ? "__unknown" : memberKey(member, ctx);
    let runtimeValue: IRNode | null = null;

    if (ts.isMethodDeclaration(member)) {
      // A static and an instance method may share a name (Buffer.compare and buf.compare).
      const methodName = hasModifier(member, ts.SyntaxKind.StaticKeyword)
        ? `__class_method_${safeName}_static_${keyInSymbol(runtimeKey, memberIndex)}_${classId}`
        : `__class_method_${safeName}_${keyInSymbol(runtimeKey, memberIndex)}_${classId}`;
      runtimeValue = lowerClassMethodClosure(member, methodName, ctx, {
        className,
        thisName,
        superName,
      });
      if (!hasModifier(member, ts.SyntaxKind.StaticKeyword)) {
        prototypeProperties.push({ key: runtimeKey, value: runtimeValue });
      }
      const metadata = lowerClassMemberMetadata(
        member,
        ctx,
        { className, thisName, superName },
        runtimeValue,
      );
      if (hasModifier(member, ts.SyntaxKind.StaticKeyword)) {
        staticMembers.push(metadata);
      } else {
        instanceMembers.push(metadata);
      }
      continue;
    }

    if (ts.isConstructorDeclaration(member)) {
      // TypeScript overload signatures have no runtime body. Only the single
      // implementation contributes a constructor closure and class metadata.
      if (!member.body) continue;
      sawConstructor = true;
      const ctorName = `__class_ctor_${safeName}_${classId}`;
      constructorValue = lowerClassMethodClosure(member, ctorName, ctx, {
        className,
        thisName,
        superName,
      });
      // The field initializers go in after the loop: a field declared after the
      // constructor initializes too (it was skipped and read undefined).
      explicitConstructorName = ctorName;
      for (const [index, parameter] of member.parameters.entries()) {
        if (!ts.isParameterPropertyDeclaration(parameter, member) || !ts.isIdentifier(parameter.name)) continue;
        const key = parameter.name.text, loc = getLoc(parameter);
        instanceMembers.push({ kind: "ObjectLiteral", loc, properties: [
          { key: "name", value: { kind: "StringLiteral", value: key, loc } },
          { key: "kind", value: { kind: "StringLiteral", value: "field", loc } },
          { key: "static", value: { kind: "BooleanLiteral", value: false, loc } },
        ] });
      }
      instanceMembers.push(
        lowerClassMemberMetadata(
          member,
          ctx,
          { className, thisName, superName },
          constructorValue,
        ),
      );
      continue;
    }

    const isStatic = hasModifier(member, ts.SyntaxKind.StaticKeyword);
    const fieldParams = {
      className,
      thisName,
      superName,
    };
    // Only a static field is a step of the making of the class; the constructor writes the others.
    if (isStatic) {
      runtimeValue = lowerClassFieldInitializerThunk(
        member.initializer,
        `__class_field_init_${safeName}_${keyInSymbol(runtimeKey, memberIndex)}_static_${memberIndex}_${classId}`,
        ctx,
        fieldParams,
        member,
      );
    }
    const metadata = lowerClassMemberMetadata(
      member,
      ctx,
      fieldParams,
      runtimeValue,
    );
    if (isStatic) {
      staticMembers.push(metadata);
    } else {
      const { value, temporaries } = lowerClassFieldInitializer(member.initializer, ctx, fieldParams, member);
      // What `super()` froze takes no field.
      const asks = hasExtends && ctx.freezing?.has(ctx.sourceFile.fileName) === true && !ts.isPrivateIdentifier(member.name);
      instanceFieldInitializers.push(...temporaries, buildInstanceFieldAssignment(runtimeKey, asks ? frozenWrite(lowerClassEnvAccess("this", member), value, getLoc(member)) : value, member));
      instanceMembers.push(metadata);
    }
  }

  if (explicitConstructorName !== null) {
    patchClassConstructorBody(ctx, explicitConstructorName, instanceFieldInitializers, hasExtends);
  }
  if (!sawConstructor) {
    constructorValue = synthesizeDefaultClassConstructor(
      `__class_ctor_${safeName}_${classId}`,
      ctx,
      { className, thisName, superName },
      instanceFieldInitializers,
      node,
    );
  }

  const classProperties: Array<{ key: string; value: IRNode }> = [
    { key: "__classKind", value: { kind: "StringLiteral", value: "class", loc: getLoc(node) } },
      { key: "__className", value: { kind: "StringLiteral", value: safeName, loc: getLoc(node) } },
      { key: "__extends", value: extendsExpr },
      { key: "__constructor", value: constructorValue },
      { key: "__prototype", value: { kind: "ObjectLiteral", properties: prototypeProperties, loc: getLoc(node) } },
    { key: "__instanceMembers", value: { kind: "ArrayLiteral", elements: instanceMembers, loc: getLoc(node) } },
    { key: "__staticMembers", value: { kind: "ArrayLiteral", elements: staticMembers, loc: getLoc(node) } },
  ];
  const construct = lowerClassConstruct(node, safeName, classId, ctx);
  if (construct !== null) classProperties.push({ key: "__construct", value: construct });
  if (ownName.self !== null) classProperties.push({ key: "__self", value: ownName.self });
  // Function.prototype.name of the class, unless it declares its own static `name`.
  const declaresStaticName = node.members.some((member) =>
    hasModifier(member, ts.SyntaxKind.StaticKeyword) && member.name !== undefined &&
    (ts.isIdentifier(member.name) || ts.isStringLiteral(member.name)) && member.name.text === "name");
  if (!declaresStaticName) {
    classProperties.push({ key: "name", value: { kind: "StringLiteral", value: classFunctionName(node, ctx), loc: getLoc(node) } });
  }
  const localClass = localClassKey(node, ctx);
  return { kind: "ObjectLiteral", properties: classProperties, ...(localClass === null ? {} : { localClass }), loc: getLoc(node) };
}

/** What says which class it is, for one inside a function, a block or a loop, or in a module that waits, which is a function. */
function localClassKey(node: ts.ClassLikeDeclarationBase, ctx: LoweringContext): string | null {
  let around = node.parent;
  while (!ts.isBlock(around) && !ts.isFunctionLike(around) && !ts.isSourceFile(around) && !ts.isCaseBlock(around)) around = around.parent;
  const { fileName } = node.getSourceFile();
  return ts.isSourceFile(around) && ctx.waitingModules?.has(fileName) !== true ? null : `${fileName}:${node.pos}`;
}

/** The key of the local class that `expression` names: a `class`, or a `const` that is one. */
function localClassNamed(expression: ts.Expression, ctx: LoweringContext): string | null {
  if (!ts.isIdentifier(expression)) return null;
  const checker = ctx.checkerByFile?.get(expression.getSourceFile().fileName), symbol = checker?.getSymbolAtLocation(expression);
  const declaration = (symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? checker?.getAliasedSymbol(symbol) : symbol)?.valueDeclaration;
  if (declaration === undefined) return null;
  if (ts.isClassLike(declaration)) return localClassKey(declaration, ctx);
  const constant = ts.isVariableDeclaration(declaration) && (ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) !== 0 ? declaration.initializer : undefined;
  return constant !== undefined && ts.isClassExpression(constant) ? localClassKey(constant, ctx) : null;
}

/** An expression that gives a class: what it names goes with it. */
function lowerClassName(expression: ts.Expression, ctx: LoweringContext): IRNode {
  const lowered = lowerExpression(expression, ctx), localClass = localClassNamed(expression, ctx);
  return localClass !== null && (lowered.kind === "Identifier" || lowered.kind === "MemberAccess") ? { ...lowered, localClass } : lowered;
}

/**
 * A class's `name` (ES NamedEvaluation): its own name, else the binding or
 * property it is assigned to, else "". The built-in errors of the prelude are
 * `__ntsc_TypeError`... and answer "TypeError".
 */
function classFunctionName(node: ts.ClassLikeDeclarationBase, ctx: LoweringContext): string {
  if (node.name !== undefined) {
    const text = node.name.text;
    if (ctx.sourceFile?.fileName === BUILTIN_ERRORS_PRELUDE_FILE && text.startsWith("__ntsc_")) return text.slice("__ntsc_".length);
    return text;
  }
  let parent: ts.Node = node.parent;
  while (ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent) || ts.isSatisfiesExpression(parent)) parent = parent.parent;
  if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) return parent.name.text;
  if (ts.isPropertyAssignment(parent) && (ts.isIdentifier(parent.name) || ts.isStringLiteral(parent.name))) return parent.name.text;
  if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(parent.left)) return parent.left.text;
  return "";
}

/**
 * `__construct(args)` of a class declared at the top of its module: a
 * function that builds an instance statically (`new Name(...args)`). A `new`
 * whose class the emitter cannot see (the class held in a variable, an option
 * or a return value) calls it on the class object at run time.
 */
function lowerClassConstruct(
  node: ts.ClassLikeDeclarationBase,
  safeName: string,
  classId: number,
  ctx: LoweringContext,
): IRNode | null {
  if (!ts.isClassDeclaration(node) || node.name === undefined || !ts.isSourceFile(node.parent)) return null;
  const constructName = `__class_construct_${safeName}_${classId}`;
  const argsName = `__ntsc_construct_args_${ctx.state.nextEnvId++}`;
  const loc = getLoc(node);
  ctx.hoistedFunctions.push({
    kind: "function",
    name: constructName,
    params: [argsName],
    paramTypes: ["array"],
    body: [{
      kind: "return",
      value: {
        kind: "Call",
        callee: lowerClassName(node.name, ctx),
        args: [{ kind: "Identifier", name: argsName, loc }],
        spreadArgs: true,
        isNew: true,
        loc,
      },
      loc,
    }],
    loc,
  });
  return { kind: "Closure", functionName: constructName, environment: getClosureEnvNode(ctx), loc };
}

function getJniClassDecoratorFqcn(node: ts.ClassDeclaration): string | null {
  if (!ts.canHaveDecorators(node)) return null;
  for (const decorator of ts.getDecorators(node) ?? []) {
    const expr = decorator.expression;
    if (!ts.isCallExpression(expr)) continue;
    if (!ts.isPropertyAccessExpression(expr.expression)) continue;
    if (
      expr.expression.expression.getText(node.getSourceFile()) !== "jni" ||
      expr.expression.name.text !== "class"
    ) {
      continue;
    }
    const first = expr.arguments[0];
    if (first && ts.isStringLiteral(first)) {
      return first.text.trim() || null;
    }
  }
  return null;
}

/** `Name` in `Name.member`, `Name[key]`, `new Name()` and `Name()`. */
function isReceiver(node: ts.Identifier): boolean {
  const parent = node.parent;
  return (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent) || ts.isNewExpression(parent) || ts.isCallExpression(parent)) && parent.expression === node;
}

/** Java makes the objects of a `@jni.class` and calls its methods: the program has no value with its name. */
function refuseUseOfJniClass(node: ts.ClassDeclaration, ctx: LoweringContext): void {
  const name = node.name, checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  if (name === undefined || checker === undefined) return;
  const own = checker.getSymbolAtLocation(name);
  const visit = (at: ts.Node): void => {
    if (ts.isIdentifier(at) && at.text === name.text && isReceiver(at) && checker.getSymbolAtLocation(at) === own) {
      throw new Error(`\`${name.text}\` é uma @jni.class: só o Java a chama; ponha o que os dois usam numa função e chame a função at ${getErrorLoc(at, ctx)}`);
    }
    ts.forEachChild(at, visit);
  };
  visit(ctx.sourceFile);
}

function getJniMethodArgsMode(member: ts.MethodDeclaration): "implicit" | "explicit" | null {
  if (!ts.canHaveDecorators(member)) return null;
  for (const decorator of ts.getDecorators(member) ?? []) {
    const expr = decorator.expression;
    if (!ts.isCallExpression(expr)) continue;
    if (!ts.isPropertyAccessExpression(expr.expression)) continue;
    if (
      expr.expression.expression.getText(member.getSourceFile()) !== "jni" ||
      expr.expression.name.text !== "method"
    ) {
      continue;
    }
    const first = expr.arguments[0];
    if (!first) return "implicit";
    if (!ts.isObjectLiteralExpression(first)) return "implicit";
    for (const prop of first.properties) {
      if (!ts.isPropertyAssignment(prop)) continue;
      if (prop.name.getText(member.getSourceFile()) !== "args") continue;
      if (
        ts.isStringLiteral(prop.initializer) &&
        (prop.initializer.text === "implicit" || prop.initializer.text === "explicit")
      ) {
        return prop.initializer.text;
      }
    }
    return "implicit";
  }
  return null;
}

type LoweredRawJniAbiKind =
  | "jvoid"
  | "jboolean"
  | "jint"
  | "juint"
  | "jlong"
  | "jfloat"
  | "jdouble"
  | "jstring"
  | "jword"
  | "jopaque";

/**
 * The type a parameter of a C entry has in the ABI: `type Count = i32` is an `i32`. The types of `native:ffi` are all
 * `number` to the checker, so what says one from the other is the name, and it is not looked into.
 */
function abiTypeName(typeNode: ts.TypeNode | undefined, checker: ts.TypeChecker | undefined): ts.TypeNode | string | undefined {
  let node = typeNode;
  while (node && checker && ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
    const symbol = checker.getSymbolAtLocation(node.typeName);
    const target = symbol && (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(symbol) : symbol;
    const declaration = target?.declarations?.find(ts.isTypeAliasDeclaration);
    if (!target || !declaration || (declaration.getSourceFile().isDeclarationFile && declaration.type.kind === ts.SyntaxKind.NumberKeyword)) {
      return target?.name ?? node;
    }
    node = declaration.type;
  }
  return node;
}

function lowerRawJniAbiKind(typeNode?: ts.TypeNode, checker?: ts.TypeChecker): LoweredRawJniAbiKind | undefined {
  const type = abiTypeName(typeNode, checker);
  if (!type) return "jopaque";
  if (typeof type === "string") return abiKindOfName(type);
  typeNode = type;
  switch (typeNode.kind) {
    case ts.SyntaxKind.StringKeyword:
      return "jstring";
    case ts.SyntaxKind.NumberKeyword:
      return "jint";
    case ts.SyntaxKind.BigIntKeyword:
      return "jlong";
    case ts.SyntaxKind.BooleanKeyword:
      return "jboolean";
    case ts.SyntaxKind.VoidKeyword:
    case ts.SyntaxKind.UndefinedKeyword:
      return "jvoid";
    default: {
      return ts.isTypeReferenceNode(typeNode) && ts.isIdentifier(typeNode.typeName) ? abiKindOfName(typeNode.typeName.text) : "jopaque";
    }
  }
}

function abiKindOfName(name: string): LoweredRawJniAbiKind {
  if (name === "string") return "jstring";
  if (name === "number" || name === "JInt" || name === "jint" || name === "i32" || name === "i16" || name === "i8") return "jint";
  if (name === "u32" || name === "u16" || name === "u8") return "juint";
  if (name === "usize" || name === "isize" || name === "ptr" || name === "voidptr") return "jword";
  if (name === "bigint" || name === "JLong" || name === "jlong") return "jlong";
  if (name === "JFloat" || name === "jfloat" || name === "f32") return "jfloat";
  if (name === "JDouble" || name === "jdouble" || name === "f64") return "jdouble";
  if (name === "boolean" || name === "JBoolean" || name === "jboolean") return "jboolean";
  return "jopaque";
}

function lowerRawJniReturnKind(
  typeNode?: ts.TypeNode,
): "number" | "boolean" | "string" | "void" | "opaque" {
  if (!typeNode) return "void";
  switch (typeNode.kind) {
    case ts.SyntaxKind.StringKeyword:
      return "string";
    case ts.SyntaxKind.NumberKeyword:
      return "number";
    case ts.SyntaxKind.BooleanKeyword:
      return "boolean";
    case ts.SyntaxKind.VoidKeyword:
    case ts.SyntaxKind.UndefinedKeyword:
      return "void";
    default: {
      if (ts.isTypeReferenceNode(typeNode) && ts.isIdentifier(typeNode.typeName)) {
        const name = typeNode.typeName.text;
        if (name === "JInt" || name === "jint" || name === "i32" || name === "f32" || name === "f64") return "number";
        if (name === "JString" || name === "jstring" || name === "StringRef") return "opaque";
      }
      return "opaque";
    }
  }
}

// @abi(...) on a top-level function marks it as a raw-ABI export (no TS env
// pointer, name kept verbatim as the symbol). Two modes:
//   "c"     — raw C scalars in the arg registers; Value-lane bodies normalize,
//             `"use raw"` bodies preserve machine words end-to-end.
//   "value" — tagged Values passed through directly (the runtime-value ABI used
//             by emitRuntimeValueCall, e.g. the self-hosted timer/GC runtime).
// An optional second literal "raw-return" (value mode only) makes the exported
// entry untag its tagged-int result into a raw C integer before returning, so a
// C-ABI caller reads a plain scalar. Use only when the function has no internal
// TS callers (they would receive an invalid Value). Needed by GC entries whose
// C callers read a raw count / boolean: ntsc_gc_collect(_auto_if_needed),
// ntsc_is_heap_payload.
// Diretiva de módulo `"use raw"` (molde da `"use strict"`): o arquivo inteiro compila
// no lane raw. Ela tem de ser o PRIMEIRO statement do arquivo — um prólogo de diretiva,
// não um comentário — para que a leitura seja sintática e não dependa de convenção
// de caminho. Kernels de runtime e módulos de sistemas podem usá-la.
function sourceFileUsesRawLane(sourceFile: ts.SourceFile | undefined): boolean {
  if (!sourceFile) return false;
  // Primeiro statement que nao seja import (imports sao declaracoes, nao prologo).
  const first = sourceFile.statements.find(
    (st) => !ts.isImportDeclaration(st) && !ts.isImportEqualsDeclaration(st),
  );
  return (
    first !== undefined &&
    ts.isExpressionStatement(first) &&
    ts.isStringLiteral(first.expression) &&
    first.expression.text === "use raw"
  );
}

type RawWordKind = "signed" | "unsigned" | "legacy";

/** Keep legacy raw words unsigned; only native integer aliases prove signedness. */
function rawTypeWordKind(type: ts.TypeNode | undefined): RawWordKind {
  if (!type) return "legacy";
  if (ts.isParenthesizedTypeNode(type)) return rawTypeWordKind(type.type);
  if (!ts.isTypeReferenceNode(type)) return "legacy";
  const name = type.typeName.getText().split(".").pop();
  if (name === "i8" || name === "i16" || name === "i32" || name === "isize") return "signed";
  if (name === "u8" || name === "u16" || name === "u32" || name === "u64" ||
      name === "usize" || name === "ptr" || name === "voidptr" || name === "opaque") return "unsigned";
  return "legacy";
}

function mergeRawWordKinds(left: RawWordKind, right: RawWordKind): RawWordKind {
  if (left === "unsigned" || right === "unsigned") return "unsigned";
  return left === "signed" || right === "signed" ? "signed" : "legacy";
}

/** Follow local initializers so `let i = length - 1` keeps `length: i32` provenance. */
function rawExpressionWordKind(node: ts.Expression, checker: ts.TypeChecker | undefined,
  seen: Set<ts.Node> = new Set()): RawWordKind {
  if (seen.has(node)) return "legacy";
  seen.add(node);
  if (ts.isParenthesizedExpression(node)) return rawExpressionWordKind(node.expression, checker, seen);
  if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) {
    const annotated = rawTypeWordKind(node.type);
    return annotated === "legacy" ? rawExpressionWordKind(node.expression, checker, seen) : annotated;
  }
  if (ts.isBinaryExpression(node)) {
    return mergeRawWordKinds(rawExpressionWordKind(node.left, checker, seen),
      rawExpressionWordKind(node.right, checker, seen));
  }
  if (ts.isCallExpression(node)) {
    return rawTypeWordKind(checker?.getResolvedSignature(node)?.getDeclaration()?.type);
  }
  if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) {
    const symbol = checker?.getSymbolAtLocation(ts.isIdentifier(node) ? node : node.name);
    for (const declaration of symbol?.getDeclarations() ?? []) {
      if (seen.has(declaration)) continue;
      seen.add(declaration);
      if (ts.isParameter(declaration) || ts.isVariableDeclaration(declaration) ||
          ts.isPropertyDeclaration(declaration) || ts.isPropertySignature(declaration)) {
        const annotated = rawTypeWordKind(declaration.type);
        if (annotated !== "legacy") return annotated;
        if ("initializer" in declaration && declaration.initializer &&
            ts.isExpression(declaration.initializer)) {
          const inferred = rawExpressionWordKind(declaration.initializer, checker, seen);
          if (inferred !== "legacy") return inferred;
        }
      }
    }
  }
  return "legacy";
}

function rawComparisonIsSigned(left: ts.Expression, right: ts.Expression,
  ctx: LoweringContext): boolean {
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  return mergeRawWordKinds(rawExpressionWordKind(left, checker),
    rawExpressionWordKind(right, checker)) === "signed";
}

// `ts.getDecorators` returns the decorator even though `ts.canHaveDecorators` is
// false for a function declaration, so do NOT gate on it.
function getNativeAbiMetadata(
  node: ts.FunctionDeclaration,
  ctx: LoweringContext,
): { mode: "c" | "value"; rawReturn: boolean; rawParams: boolean } | null {
  try {
    if (ctx.nativeAbiCFunctionKeys?.has(nativeAbiFunctionKey(node))) {
      return { mode: "c", rawReturn: false, rawParams: false };
    }
    return readNativeAbiAnnotation(node, ctx.sourceFile)?.annotation ?? null;
  } catch (error) {
    throw new Error(`[lower] ${error instanceof Error ? error.message : String(error)} em ${getErrorLoc(node, ctx)}`);
  }
}

// string/array kinds need the JNI env (NewStringUTF / array pinning), which
// abi.c does not carry — reject them at compile time.
const ABI_C_FORBIDDEN_KINDS = new Set<string>([
  "jstring",
  "jarray",
  "jintArray",
  "jlongArray",
  "jfloatArray",
  "jdoubleArray",
  "jbooleanArray",
  "jbyteArray",
  "jshortArray",
  "jcharArray",
]);

function assertAbiCKindsAllowed(
  kinds: readonly string[],
  returnAbiKind: string | undefined,
  name: string,
  node: ts.FunctionDeclaration,
  ctx: LoweringContext,
): void {
  for (const k of kinds) {
    if (ABI_C_FORBIDDEN_KINDS.has(k)) {
      throw new Error(
        `[lower] abi.c '${name}': parâmetro do tipo '${k}' exige JNI env e não é suportado (proibido: string/array) em ${getErrorLoc(node, ctx)}`,
      );
    }
  }
  if (returnAbiKind && ABI_C_FORBIDDEN_KINDS.has(returnAbiKind)) {
    throw new Error(
      `[lower] abi.c '${name}': retorno do tipo '${returnAbiKind}' exige JNI env e não é suportado em ${getErrorLoc(node, ctx)}`,
    );
  }
}

function lowerJniDecoratorClass(
  node: ts.ClassDeclaration,
  fqcn: string,
  ctx: LoweringContext,
): TopLevelStmt[] {
  const out: TopLevelStmt[] = [];
  const seen = new Set<string>();
  for (const member of node.members) {
    if (!ts.isMethodDeclaration(member)) continue;
    const argsMode = getJniMethodArgsMode(member);
    if (!argsMode) continue;
    const methodName = member.name.getText(ctx.sourceFile);
    if (seen.has(methodName)) {
      throw new Error(
        `[lower] @jni.method '${methodName}' appears more than once in @jni.class '${fqcn}' at ${getErrorLoc(member, ctx)}`,
      );
    }
    seen.add(methodName);
    const exportName = buildJniExportName(fqcn, methodName);
    lowerFunction(member, exportName, ctx);
    const fn = ctx.hoistedFunctions.find(
      (candidate): candidate is TopLevelStmt & { kind: "function"; [k: string]: unknown } =>
        candidate.kind === "function" && candidate.name === exportName,
    );
    if (!fn) {
      throw new Error(`[lower] JNI function not synthesized for ${exportName}`);
    }
    const explicitAbiKinds = member.parameters.map((p) => lowerRawJniAbiKind(p.type) ?? "jopaque");
    const rawJniParamAbiKinds =
      argsMode === "explicit"
        ? explicitAbiKinds
        : (["jopaque", "jopaque", ...explicitAbiKinds] as const);
    Object.assign(fn, {
      rawAbi: "jni",
      rawJniParamAbiKinds: [...rawJniParamAbiKinds],
      rawJniReturnAbiKind: lowerRawJniAbiKind(member.type),
      rawJniReturnKind: lowerRawJniReturnKind(member.type),
    });
  }
  return out;
}

/**
 * A block from its first `using` on (parser/using.ts). The functions it declares are the block's: they come before, and `later` has none.
 */
function lowerHeldBlock(later: readonly ts.Statement[], ctx: LoweringContext): TopLevelStmt[] {
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName), id = ctx.state.nextEnvId++;
  const all = later.flatMap((one) => ts.isVariableStatement(one) && isUsingList(one.declarationList) ? one.declarationList.declarations.map((declaration) => heldBy(declaration, checker)) : []);
  const owed: Owed | undefined = owes(all) ? { variable: { kind: "Identifier", name: `__ntsc_held_owed_${id}` } } : undefined;
  let last = true;
  const hold = (declarations: readonly ts.VariableDeclaration[], at: number, after: () => TopLevelStmt[]): TopLevelStmt[] => {
    const declaration = declarations[at];
    if (declaration === undefined) return after();
    if (!ts.isIdentifier(declaration.name) || declaration.initializer === undefined) throw unsupportedLoweringError("statement", declaration, ctx);
    const name = renamedText(declaration.name, declaration.name.text, ctx), isLast = last;
    last = false;
    const made = bindingDeclaration(name, lowerExpression(declaration.initializer, ctx), ctx);
    const rest = hold(declarations, at + 1, after);
    return [...made, ...lowerHeld({ value: bindingReference(name, ctx, undefined), held: heldBy(declaration, checker), owed, last: isLast, rest, id: ctx.state.nextEnvId++ })];
  };
  const from = (start: number): TopLevelStmt[] => {
    const out: TopLevelStmt[] = [];
    for (let index = start; index < later.length; index += 1) {
      const statement = later[index]!;
      if (ts.isVariableStatement(statement) && isUsingList(statement.declarationList)) return [...out, ...hold(statement.declarationList.declarations, 0, () => from(index + 1))];
      out.push(...lowerStatement(statement, ctx));
    }
    return out;
  };
  return [...(owed === undefined ? [] : [{ kind: "decl", name: owed.variable.name, initializer: { kind: "Literal", value: 0 } } satisfies TopLevelStmt]), ...from(0)];
}

// Corpo de funcao com HOISTING de declaracoes de funcao.
//
// `function f() {}` dentro de outra funcao vira um binding local (o mesmo
// caminho de `const f = () => {}`, que sempre funcionou). Baixar as declaracoes
// PRIMEIRO da a semantica de hoisting do JavaScript: usar antes de declarar vale.
// Sem isto o emitter recebia um statement `kind:"function"` no meio do corpo, que
// ele so sabe tratar no topo do modulo — e o nome ficava sem resolver
// ("Unresolved identifier"), quebrando qualquer funcao auxiliar declarada dentro
// de um componente.
function lowerFunctionBodyStatements(
  statements: readonly ts.Statement[],
  ctx: LoweringContext,
): TopLevelStmt[] {
  const block = statements[0]?.parent;
  const owned = block !== undefined && ts.isBlock(block) && block.statements === statements ? ctx.ownership?.scopes.get(block) : undefined;
  const body = lowerScopeStatements(statements, ctx);
  return owned === undefined ? body : ownershipScope(owned, body);
}

function lowerScopeStatements(
  statements: readonly ts.Statement[],
  ctx: LoweringContext,
): TopLevelStmt[] {
  const hoisted: TopLevelStmt[] = [];
  const rest: TopLevelStmt[] = [];
  for (let index = 0; index < statements.length; index += 1) {
    const statement = statements[index]!;
    if (ts.isFunctionDeclaration(statement) && statement.name !== undefined) {
      hoisted.push(...lowerStatement(statement, ctx));
      continue;
    }
    if (ts.isVariableStatement(statement) && isUsingList(statement.declarationList)) {
      const later = statements.slice(index), isHoisted = (one: ts.Statement): boolean => ts.isFunctionDeclaration(one) && one.name !== undefined;
      for (const one of later.filter(isHoisted)) hoisted.push(...lowerStatement(one, ctx));
      return [...hoisted, ...rest, ...lowerHeldBlock(later.filter((one) => !isHoisted(one)), ctx)];
    }
    rest.push(...lowerStatement(statement, ctx));
  }
  return [...hoisted, ...rest];
}

/**
 * `function f(x = v)`: o padrao vale quando o argumento chega `undefined` —
 * omitido ou passado explicitamente —, como em JS. Os `if` gerados rodam ANTES
 * do registro de ambiente da funcao (que copia os parametros capturados), senao
 * a closure capturaria `undefined`; por isso `defaultsCtx` ve os parametros
 * como locais simples e o resto pela cadeia lexica de fora. Um padrao que cria
 * uma funcao e a excecao: os parametros ganham o proprio escopo, ja em registro,
 * e o padrao grava nele (`enterFunctionScope`).
 */
function lowerParameterDefaults(
  declared: readonly ts.ParameterDeclaration[],
  defaultsCtx: LoweringContext,
  parameterNames: ReadonlyMap<ts.ParameterDeclaration, string> = new Map(),
): TopLevelStmt[] {
  const out: TopLevelStmt[] = [];
  for (const p of declared) {
    if (p.initializer === undefined) continue;
    const name = ts.isIdentifier(p.name) ? p.name.getText(defaultsCtx.sourceFile) : parameterNames.get(p);
    if (name === undefined) continue;
    const loc = getLoc(p);
    out.push({
      kind: "if",
      condition: {
        kind: "Binary",
        op: "strictEq",
        left: { kind: "Identifier", name, loc },
        right: { kind: "UndefinedLiteral", loc },
        loc,
      },
      then: [
        {
          kind: "expr",
          ir: {
            kind: "Assignment",
            op: "assign",
            target: assignableReference(name, defaultsCtx, loc),
            value: lowerExpression(p.initializer, defaultsCtx),
            loc,
          },
        },
      ],
      loc,
    });
  }
  return out;
}

function assignableReference(name: string, ctx: LoweringContext, loc: SourceLoc | undefined): Extract<IRNode, { kind: "Identifier" | "MemberAccess" }> {
  const resolved = resolveBinding(ctx.lexical, name);
  return resolved.kind === "captured" ? { ...resolved.access, loc } : { kind: "Identifier", name, loc };
}

function containsFunction(node: ts.Node): boolean {
  return ts.isFunctionLike(node) || ts.isClassLike(node) || ts.forEachChild(node, containsFunction) === true;
}

/** A destructured parameter: it arrives as `name` and is destructured on entry. */
interface PatternParameter {
  parameter: ts.ParameterDeclaration;
  name: string;
}

interface FunctionScope {
  bodyCtx: LoweringContext;
  /** Parameter defaults, then the function's environment record. */
  prologue: TopLevelStmt[];
}

/**
 * Enters a function: parameters, its `this`, `var`s and the top-level
 * declarations of its body form the function scope, with a record when a
 * closure captures any of them. A class member first gets its bound
 * `{ this, super, outer }` environment.
 */
function enterFunctionScope(
  node: ts.FunctionLikeDeclaration | ts.ClassStaticBlockDeclaration,
  name: string,
  ctx: LoweringContext,
  params: readonly string[],
  paramKeys: readonly string[],
  callThis: CallThisPlan | null,
  patternParams: readonly PatternParameter[] = [],
): FunctionScope {
  const lexical = enterFunction(ctx.lexical, nextFunctionId(ctx), isClassGeneratedFunctionName(name));
  const bindings: ScopeBinding[] = params.map((param, index) => ({
    name: param,
    captured: ctx.state.capturedVars.has(paramKeys[index]!),
    initial: { kind: "Identifier", name: param },
  }));
  if (callThis) bindings.push({ name: callThis.name, captured: callThis.captured, initial: { kind: "Identifier", name: callThis.name } });
  for (const pattern of patternParams) bindings.push(...scopeBindings(patternDeclarations(pattern.parameter.name, ctx), ctx));
  // A function made by a default (`(x, f = () => x)`) reads the parameters, never the names of the body: they are a scope around it.
  const declared = ts.isClassStaticBlockDeclaration(node) ? [] : node.parameters;
  const outside = declared.some((p) => p.initializer !== undefined && containsFunction(p.initializer)) ? bindings.splice(0) : null;
  const own = new Set((outside ?? bindings).map((binding) => binding.name));
  const { body } = node;
  if (body !== undefined && ts.isBlock(body)) {
    const seen = own;
    for (const binding of scopeBindings([...blockScopedDeclarations(body.statements, ctx), ...varDeclarations(body, ctx)], ctx)) {
      if (seen.has(binding.name)) continue;
      seen.add(binding.name);
      bindings.push(binding);
    }
  }
  // An arrow keeps the `this` around it; any other function has its own.
  const currentThisName = ts.isArrowFunction(node) ? ctx.currentThisName : (callThis?.name ?? null);
  const plain = enterScope(lexical, bindings.map((binding) => ({ name: binding.name, captured: false })), () => "");
  const parameterNames = new Map<ts.ParameterDeclaration, string>(patternParams.map((pattern) => [pattern.parameter, pattern.name]));
  const recordName = (): string => `_env_local_${ctx.state.nextEnvId++}`;
  const parameters = outside === null ? null : enterScope(lexical, outside, recordName);
  const defaults = lowerParameterDefaults(declared, { ...ctx, lexical: parameters?.state ?? plain.state, currentThisName }, parameterNames);
  const entered = enterScope(parameters?.state ?? lexical, bindings, recordName);
  const bodyCtx: LoweringContext = { ...ctx, lexical: entered.state, currentThisName };
  const destructured = patternParams.flatMap((pattern) =>
    lowerPatternBinding(pattern.parameter.name, { kind: "Identifier", name: pattern.name }, bodyCtx,
      (bindingName, value) => bindingDeclaration(bindingName, value, bodyCtx)));
  return {
    bodyCtx,
    prologue: [
      ...(parameters?.prologue ?? []), ...defaults, ...entered.prologue, ...destructured, ...(ts.isClassStaticBlockDeclaration(node) ? [] : generatorStart(node)),
    ],
  };
}

/** `() => value`. */
function lowerArrowExpression(value: ts.Expression, ctx: LoweringContext): TopLevelStmt[] {
  const body: TopLevelStmt[] = [{ kind: "return", value: lowerExpression(value, ctx), loc: getLoc(value) }];
  const owned = ctx.ownership?.scopes.get(value);
  return owned === undefined ? body : ownershipScope(owned, body);
}

/**
 * What a task of another thread is made in: a record of its own with a copy of
 * the variables around it that it reads, and nothing outside it.
 */
function taskContext(captured: readonly ts.Identifier[], ctx: LoweringContext): LoweringContext {
  const names = captured.map((use) => renamedText(use, use.text, ctx));
  const scope: LexicalScope = {
    bindings: new Map<string, string | null>(names.map((name, index) => [name, String(index)])),
    record: {
      kind: "ObjectLiteral",
      properties: [
        ...names.map((name, index) => ({ key: String(index), value: bindingReference(name, ctx, getLoc(captured[index]!)) })),
        { key: ENV_OUTER_SLOT, value: { kind: "NullLiteral" as const } },
      ],
    },
    owner: ctx.lexical.functionId,
  };
  return { ...ctx, lexical: { ...ctx.lexical, scopes: names.length === 0 ? [] : [scope], closureEnv: null } };
}

function lowerFunction(
  node: ts.FunctionLikeDeclaration,
  name: string,
  around: LoweringContext,
): IRNode {
  const captured = around.threads?.captures.get(node);
  const ctx = captured === undefined ? around : taskContext(captured, around);
  if (ctx.threads?.sent.has(node)) ctx.threads.names.set(name, node);
  const params: string[] = [];
  const paramKeys: string[] = [];
  const paramTypes: IRTypeHint[] = [];
  let restIndex: number | undefined;
  const patternParams: PatternParameter[] = [];
  for (const p of node.parameters) {
    if (isThisParameter(p)) continue;
    if (p.dotDotDotToken !== undefined) restIndex = params.length;
    if (ts.isIdentifier(p.name)) {
      params.push(p.name.getText(ctx.sourceFile));
      paramKeys.push(ntscDeclarationKey(p.name));
    } else {
      // `({ a, b }) => ...`: an unnamed parameter, destructured on entry.
      const synthetic = `__ntsc_param_${params.length}_${ctx.state.nextEnvId++}`;
      params.push(synthetic);
      paramKeys.push(synthetic);
      patternParams.push({ parameter: p, name: synthetic });
    }
    paramTypes.push(lowerParameterTypeHint(p, ctx));
  }
  const callThis = planCallThis(node, ctx);
  // The closure gets the innermost record around its definition.
  const closureEnvNode = innermostRecord(ctx.lexical);
  const { bodyCtx, prologue } = enterFunctionScope(node, name, ctx, params, paramKeys, callThis, patternParams);

  const ownFields = ts.isConstructorDeclaration(node) ? lowerParameterProperties(node, bodyCtx) : [];
  const statements = node.body
    ? ts.isBlock(node.body)
      ? lowerFunctionBodyStatements(node.body.statements, bodyCtx)
      : lowerArrowExpression(node.body, bodyCtx)
    : [];
  const body = ts.isConstructorDeclaration(node) && isDerivedClass(node.parent) ? afterSuperCall(statements, ownFields) : [...ownFields, ...statements];

  ctx.hoistedFunctions.push({
    kind: "function",
    name,
    params,
    paramTypes,
    ...lowerFunctionReturnType(node, ctx),
    ...suspension(node),
    ...(callThis ? { bindsThis: true } : {}),
    ...(restIndex !== undefined ? { restIndex } : {}),
    body: [...(callThis ? [callThis.decl] : []), ...takeTemporaries(bodyCtx.lexical), ...prologue, ...body],
    loc: getLoc(node),
  });

  return {
    kind: "Closure",
    functionName: name,
    environment: closureEnvNode,
    loc: getLoc(node),
  };
}

/** Parameter annotations exclude the implicit undefined of optional parameters. */
const MACHINE_WORDS: ReadonlySet<string> = new Set(["usize", "isize", "i8", "u8", "i16", "u16", "i32", "u32"]);

/** The parameters of a function, when each one is declared with a number type of native:ffi (`IRFunctionDeclaration.machineParams`). A `ptr` is none: it may be an object. */
function lowerMachineParams(node: ts.SignatureDeclaration): IRFunctionDeclaration["machineParams"] {
  const out: ("word" | "real")[] = [];
  for (const { type, questionToken, initializer, dotDotDotToken } of node.parameters) {
    if (type === undefined || questionToken !== undefined || initializer !== undefined || dotDotDotToken !== undefined || !ts.isTypeReferenceNode(type) || !ts.isIdentifier(type.typeName)) return undefined;
    const name = type.typeName.text;
    if (name !== "f64" && !MACHINE_WORDS.has(name)) return undefined;
    out.push(name === "f64" ? "real" : "word");
  }
  return out;
}

function lowerParameterTypeHint(
  parameter: ts.ParameterDeclaration,
  ctx: LoweringContext,
): IRTypeHint {
  const source = parameter.getSourceFile();
  const checker = source && parameter.pos >= 0
    ? ctx.checkerByFile?.get(source.fileName)
    : undefined;
  if (checker) return lowerCheckedTypeHint(checker.getTypeAtLocation(parameter.name), checker);
  if (parameter.questionToken && !parameter.initializer) return "unknown";
  return lowerTypeHint(parameter.type);
}

function lowerFunctionReturnType(
  node: ts.SignatureDeclaration,
  ctx: LoweringContext,
): Pick<IRFunctionDeclaration, "returnType" | "returnTypeSource"> {
  const source = node.getSourceFile();
  const checker = source && node.pos >= 0 ? ctx.checkerByFile?.get(source.fileName) : undefined;
  const signature = checker?.getSignatureFromDeclaration(node);
  if (!checker || !signature) return { returnType: lowerTypeHint(node.type) };
  return {
    returnType: lowerCheckedTypeHint(checker.getReturnTypeOfSignature(signature), checker),
    returnTypeSource: "checker",
  };
}

function lowerCheckedTypeHint(type: ts.Type, checker: ts.TypeChecker): IRTypeHint {
  if (type.isUnion()) {
    const hints = new Set(type.types.map((part) => lowerCheckedTypeHint(part, checker)));
    return hints.size === 1 ? [...hints][0]! : "unknown";
  }
  if (type.flags & ts.TypeFlags.StringLike) return "string";
  if (type.flags & ts.TypeFlags.NumberLike) return "number";
  if (type.flags & ts.TypeFlags.BooleanLike) return "boolean";
  if (type.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)) return "undefined";
  if (type.flags & ts.TypeFlags.Null) return "null";
  if (checker.isArrayType(type) || checker.isTupleType(type)) return "array";
  if (type.getCallSignatures().length > 0) return "function";
  if (type.flags & ts.TypeFlags.Object) return "object";
  return "unknown";
}

function lowerTypeHint(typeNode?: ts.TypeNode): IRTypeHint {
  if (!typeNode) return "unknown";
  switch (typeNode.kind) {
    case ts.SyntaxKind.NumberKeyword:
      return "number";
    case ts.SyntaxKind.BooleanKeyword:
      return "boolean";
    case ts.SyntaxKind.StringKeyword:
      return "string";
    case ts.SyntaxKind.LiteralType: {
      const literal = (typeNode as ts.LiteralTypeNode).literal;
      if (ts.isStringLiteral(literal)) return "string";
      if (ts.isNumericLiteral(literal)) return "number";
      if (ts.isPrefixUnaryExpression(literal) && ts.isNumericLiteral(literal.operand)) return "number";
      if (literal.kind === ts.SyntaxKind.TrueKeyword || literal.kind === ts.SyntaxKind.FalseKeyword) return "boolean";
      if (literal.kind === ts.SyntaxKind.NullKeyword) return "null";
      return "unknown";
    }
    case ts.SyntaxKind.UndefinedKeyword:
    case ts.SyntaxKind.VoidKeyword:
      return "undefined";
    case ts.SyntaxKind.NullKeyword:
      return "null";
    case ts.SyntaxKind.AnyKeyword:
    case ts.SyntaxKind.UnknownKeyword:
      return "unknown";
    case ts.SyntaxKind.ObjectKeyword:
    case ts.SyntaxKind.TypeLiteral:
      return "object";
    case ts.SyntaxKind.ArrayType:
    case ts.SyntaxKind.TupleType:
      return "array";
    case ts.SyntaxKind.FunctionType:
      return "function";
    case ts.SyntaxKind.TypeReference: {
      const ref = typeNode as ts.TypeReferenceNode;
      if (ts.isIdentifier(ref.typeName)) {
        switch (ref.typeName.text) {
          case "Error":
            return "error";
          case "Array":
            return "array";
          case "Function":
            return "function";
          case "String":
            return "string";
          case "Number":
            return "number";
          case "Boolean":
            return "boolean";
          default:
            return "unknown";
        }
      }
      return "unknown";
    }
    case ts.SyntaxKind.UnionType: {
      const union = typeNode as ts.UnionTypeNode;
      const lowered = Array.from(new Set(union.types.map((item) => lowerTypeHint(item))));
      return lowered.length === 1 ? lowered[0]! : "unknown";
    }
    default:
      return "unknown";
  }
}


/** `new Error(expr)`: the message is evaluated (and converted to a string) at run time. */
function lowerDynamicErrorMessage(argument: ts.Expression, ctx: LoweringContext,
  loc: ReturnType<typeof getLoc>, name = "Error"): IRNode {
  return {
    kind: "Call",
    callee: { kind: "Identifier", name: NATIVE_TS_ERROR_INTRINSICS.withMessage, loc },
    args: [lowerExpression(argument, ctx), { kind: "StringLiteral", value: name }],
    loc,
  };
}

/**
 * `Error`, `TypeError`, ... as the language's global constructor — not a user
 * binding or class of the same name.
 */
export function builtinErrorConstructor(expression: ts.Expression, ctx: LoweringContext): string | null {
  if (!ts.isIdentifier(expression)) return null;
  const name = expression.text;
  if (builtinErrorIndex(name) < 0) return null;
  if (resolveBinding(ctx.lexical, name).kind !== "free") return null;
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  const declaration = checker?.getSymbolAtLocation(expression)?.declarations?.[0];
  if (declaration !== undefined && !declaration.getSourceFile().hasNoDefaultLib) return null;
  return name;
}

/** `new TypeError(m)` / `TypeError(m)`: a native error; no argument (or undefined) is an empty message. */
function lowerBuiltinError(
  name: string,
  args: readonly ts.Expression[],
  ctx: LoweringContext,
  loc: ReturnType<typeof getLoc>,
): IRNode {
  const error = lowerErrorWithMessage(name, args, ctx, loc), cause = errorCause(name, args);
  return cause === null ? error : typedCall("__ntsc_error_with_cause", [error, lowerExpression(cause, ctx)], loc);
}

/** `value` of `new Error(message, { cause: value })`, or null when there is none. */
export function errorCause(name: string, args: readonly ts.Expression[]): ts.Expression | null {
  const options = args[name === "AggregateError" ? 2 : 1];
  const written = options !== undefined && ts.isObjectLiteralExpression(options) ? options.properties : [];
  const property = written.length === 1 ? written[0]! : undefined;
  if (property === undefined || property.name === undefined || !ts.isIdentifier(property.name) || property.name.text !== "cause") return null;
  if (ts.isPropertyAssignment(property)) return property.initializer;
  return ts.isShorthandPropertyAssignment(property) ? property.name : null;
}

function lowerErrorWithMessage(
  name: string,
  args: readonly ts.Expression[],
  ctx: LoweringContext,
  loc: ReturnType<typeof getLoc>,
): IRNode {
  // `new AggregateError(errors, message)`: errors is evaluated first (argument
  // order), then the native error with the second argument as its message gets
  // `errors`, the iterable's values (native:globals).
  if (name === "AggregateError") {
    const errors: IRNode = args[0] !== undefined ? lowerExpression(args[0], ctx) : { kind: "UndefinedLiteral", loc };
    return {
      kind: "Call",
      callee: { kind: "Identifier", name: "__ntsc_aggregate_error_init", loc },
      args: [errors, lowerBuiltinErrorMessage(name, args[1], ctx, loc)],
      loc,
    };
  }
  if (name === SUPPRESSED) return newSuppressedError(args.map((argument) => lowerExpression(argument, ctx)), loc);
  return lowerBuiltinErrorMessage(name, args[0], ctx, loc);
}

function lowerBuiltinErrorMessage(
  name: string,
  first: ts.Expression | undefined,
  ctx: LoweringContext,
  loc: ReturnType<typeof getLoc>,
): IRNode {
  if (first === undefined) return { kind: "NewError", message: "", name, loc };
  if (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first)) {
    return { kind: "NewError", message: first.text, name, loc: getLoc(first) };
  }
  return lowerDynamicErrorMessage(first, ctx, loc, name);
}

/**
 * `[a, ...xs, b]` and a spread argument list: a new array, filled in source
 * order at run time — `xs` is iterated before `b` is evaluated, as in JavaScript.
 */
function lowerSpreadList(
  elements: readonly ts.Expression[],
  ctx: LoweringContext,
  loc: SourceLoc | undefined,
): IRNode {
  const append = (target: IRNode, source: IRNode): IRNode => ({
    kind: "Call",
    callee: { kind: "Identifier", name: NATIVE_ARRAY_APPEND },
    args: [target, source],
    loc,
  });
  let current: IRNode = { kind: "ArrayLiteral", elements: [], loc };
  let started = false;
  let pending: IRNode[] = [];
  const flush = (): void => {
    if (pending.length === 0) return;
    const literal: IRNode = { kind: "ArrayLiteral", elements: pending, loc };
    current = started ? append(current, literal) : literal;
    started = true;
    pending = [];
  };
  for (const element of elements) {
    if (ts.isSpreadElement(element)) {
      flush();
      current = append(current, listedValues(element.expression, lowerIterationSource(element.expression, ctx), ctx));
      started = true;
    } else {
      pending.push(lowerExpression(element, ctx));
    }
  }
  flush();
  return current;
}

/** `name` is the language's global (lib), not a user binding: `Number`, `Math`, `parseInt`. */
/**
 * The expression is a class value: a class's name, or anything typed as the
 * class's constructor (`const C = http.ClientRequest`), not an instance.
 */
function isClassReference(expression: ts.Expression, ctx: LoweringContext): boolean {
  const checker = ctx.checkerByFile?.get(expression.getSourceFile().fileName);
  let symbol = checker?.getSymbolAtLocation(expression);
  if (!checker) return false;
  if (symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0) symbol = checker.getAliasedSymbol(symbol);
  if (symbol !== undefined && (symbol.flags & ts.SymbolFlags.Class) !== 0) return true;
  const type = checker.getTypeAtLocation(expression);
  const typeSymbol = type.getSymbol();
  return typeSymbol !== undefined && (typeSymbol.flags & ts.SymbolFlags.Class) !== 0 && type.getConstructSignatures().length > 0;
}

/**
 * The target of a `new` is an identifier naming a class (or an alias of one):
 * the emitter sees its literal. A member (`ns.Foo` of a namespace import) is
 * not: the emitter may not reach the literal through the namespace object.
 */
function newTargetIsClassName(expression: ts.Expression, ctx: LoweringContext): boolean {
  if (!ts.isIdentifier(expression)) return false;
  const checker = ctx.checkerByFile?.get(expression.getSourceFile().fileName);
  if (!checker) return false;
  let symbol = checker.getSymbolAtLocation(expression);
  if (symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0) symbol = checker.getAliasedSymbol(symbol);
  if (symbol === undefined) return false;
  // The standard library has its classes as variables (`declare var Uint8Array: Uint8ArrayConstructor`): the name says which one it is all the same.
  return (symbol.flags & ts.SymbolFlags.Class) !== 0 ||
    symbol.valueDeclaration !== undefined && ts.isVariableDeclaration(symbol.valueDeclaration) && symbol.valueDeclaration.getSourceFile().hasNoDefaultLib;
}

/** A named function expression whose body reads its own name (`function f() { ... f ... }`). */
function functionExpressionCallsItself(node: ts.FunctionExpression, ctx: LoweringContext): boolean {
  const checker = ctx.checkerByFile?.get(node.getSourceFile().fileName);
  const name = node.name;
  if (!checker || name === undefined || node.body === undefined) return false;
  const symbol = checker.getSymbolAtLocation(name);
  if (symbol === undefined) return false;
  let found = false;
  const visit = (child: ts.Node): void => {
    if (found) return;
    if (ts.isIdentifier(child) && child.text === name.text && checker.getSymbolAtLocation(child) === symbol) {
      found = true;
      return;
    }
    ts.forEachChild(child, visit);
  };
  visit(node.body);
  return found;
}

function isLibGlobal(identifier: ts.Identifier, ctx: LoweringContext): boolean {
  if (resolveBinding(ctx.lexical, identifier.text).kind !== "free") return false;
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  const declaration = checker?.getSymbolAtLocation(identifier)?.declarations?.[0];
  return declaration === undefined || declaration.getSourceFile().hasNoDefaultLib;
}

/** `Map.groupBy(…)`, of the class of native:map, however the program imported it. */
export function isMapGroupBy(node: ts.Node, checker: ts.TypeChecker | undefined): node is ts.CallExpression {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression) || node.expression.name.text !== "groupBy" || !ts.isIdentifier(node.expression.expression)) return false;
  const written = checker?.getSymbolAtLocation(node.expression.expression);
  const symbol = written !== undefined && (written.flags & ts.SymbolFlags.Alias) !== 0 ? checker?.getAliasedSymbol(written) : written;
  const owner = symbol?.declarations?.[0]?.parent.parent;
  return symbol?.name === "Map" && owner !== undefined && ts.isModuleDeclaration(owner) && owner.name.text === "native:map";
}

/** The method name an accessor lowers to: `__ntsc_get_<name>` / `__ntsc_set_<name>`. */
function accessorMethodKey(member: ts.AccessorDeclaration, ctx: LoweringContext): string {
  return (ts.isGetAccessorDeclaration(member) ? "__ntsc_get_" : "__ntsc_set_") + memberKey(member, ctx);
}

/** `obj.x`, and `obj["x"]` with a key that is one text. */
type NamedAccess = ts.PropertyAccessExpression | ts.ElementAccessExpression;
const isNamedAccess = (node: ts.Node): node is NamedAccess => ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node);

function accessedKey(node: NamedAccess, checker: ts.TypeChecker): string | null {
  if (ts.isPropertyAccessExpression(node)) return memberNameKey(node.name);
  const key = node.argumentExpression;
  if (ts.isStringLiteralLike(key)) return key.text;
  const type = ts.isIdentifier(key) ? checker.getTypeAtLocation(key) : null;
  return type?.isStringLiteral() === true ? type.value : null;
}

/**
 * Whether `obj.x` or `obj["x"]` resolves to a getter/setter declared outside the standard
 * library (a class of the program or of a runtime, or the native types, whose
 * runtimes implement those members as accessors). One of an object literal is
 * called here only when `obj` is that literal; otherwise it is read by name.
 */
function propertyAccessor(node: NamedAccess, kind: "get" | "set", ctx: LoweringContext): boolean {
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  if (!checker || node.pos < 0) return false;
  const key = accessedKey(node, checker);
  if (key === null) return false;
  const symbol = ts.isPropertyAccessExpression(node) ? checker.getSymbolAtLocation(node.name)
    : checker.getPropertyOfType(checker.getApparentType(checker.getNonNullableType(checker.getTypeAtLocation(node.expression))), key);
  const declarations = symbol?.declarations ?? [];
  return declarations.some((declaration) =>
    (kind === "get" ? ts.isGetAccessorDeclaration(declaration) : ts.isSetAccessorDeclaration(declaration)) &&
    !declaration.getSourceFile().hasNoDefaultLib && (!isLiteralAccessor(declaration) || isMadeByLiteralOf(node.expression, declaration, checker)));
}

function lowerAccessorCall(node: NamedAccess, kind: "get" | "set", args: IRNode[], ctx: LoweringContext): IRNode {
  const loc = getLoc(node), checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName), key = checker === undefined ? null : accessedKey(node, checker);
  if (key === null) throw unsupportedLoweringError("expression", node, ctx);
  return {
    kind: "Call",
    callee: {
      kind: "MemberAccess",
      object: lowerExpression(node.expression, ctx),
      property: (kind === "get" ? "__ntsc_get_" : "__ntsc_set_") + key,
      computed: false,
      loc,
    },
    args,
    thisArg: lowerExpression(node.expression, ctx),
    loc,
  };
}

/** A receiver that can be read twice (a compound assignment through accessors reads it for get and set). */
function isRepeatableReceiver(node: ts.Expression): boolean {
  if (ts.isIdentifier(node) || node.kind === ts.SyntaxKind.ThisKeyword) return true;
  if (ts.isPropertyAccessExpression(node)) return isRepeatableReceiver(node.expression);
  if (ts.isParenthesizedExpression(node)) return isRepeatableReceiver(node.expression);
  return false;
}

const ACCESSOR_COMPOUND_OPS: Partial<Record<ts.SyntaxKind, ArithmeticOp | "band" | "bor" | "bxor" | "shl" | "shr" | "ushr">> = {
  [ts.SyntaxKind.PlusEqualsToken]: "add",
  [ts.SyntaxKind.MinusEqualsToken]: "sub",
  [ts.SyntaxKind.AsteriskEqualsToken]: "mul",
  [ts.SyntaxKind.SlashEqualsToken]: "div",
  [ts.SyntaxKind.PercentEqualsToken]: "mod",
  [ts.SyntaxKind.AsteriskAsteriskEqualsToken]: "pow",
};

/**
 * `obj.x = v`, `obj.x op= v` and `obj.x++`/`--` when x is a setter: the setter
 * (with the getter for the compound forms). As a statement the value is not
 * read; as an expression the result is the getter's value after the set.
 */
function lowerAccessorWrite(node: ts.Expression, ctx: LoweringContext): IRNode | null {
  const loc = getLoc(node);
  let target: NamedAccess | null = null;
  let valueOf: ((read: () => IRNode) => IRNode) | null = null;
  let resultAfter: ((read: () => IRNode) => IRNode) | null = null;
  if (ts.isBinaryExpression(node) && isNamedAccess(node.left)) {
    const operator = node.operatorToken.kind;
    if (operator === ts.SyntaxKind.EqualsToken) {
      target = node.left;
      const right = node.right;
      valueOf = () => lowerExpression(right, ctx);
    } else if (ACCESSOR_COMPOUND_OPS[operator] !== undefined) {
      target = node.left;
      const op = ACCESSOR_COMPOUND_OPS[operator]!;
      const right = node.right;
      valueOf = (read) => operationNode(op, read(), lowerExpression(right, ctx), loc);
    }
  } else if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
    (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken) &&
    isNamedAccess(node.operand)) {
    target = node.operand;
    const delta = node.operator === ts.SyntaxKind.PlusPlusToken ? 1 : -1;
    valueOf = (read) => ({ kind: "Binary", op: "add", left: read(), right: { kind: "Literal", value: delta, loc }, loc } as IRNode);
    if (ts.isPostfixUnaryExpression(node)) {
      resultAfter = (read) => ({ kind: "Binary", op: "sub", left: read(), right: { kind: "Literal", value: delta, loc }, loc } as IRNode);
    }
  }
  if (target === null || valueOf === null || !propertyAccessor(target, "set", ctx)) return null;
  const access = target;
  const read = (): IRNode => lowerAccessorCall(access, "get", [], ctx);
  const compound = !(ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken);
  if (compound && !isRepeatableReceiver(access.expression)) {
    throw new Error(`\`${node.getText()}\` escreve por um get/set de um valor que é calculado na hora, e ele seria calculado duas vezes; ponha o objeto numa \`const\` antes at ${getErrorLoc(node, ctx)}`);
  }
  const set = lowerAccessorCall(access, "set", [valueOf(read)], ctx);
  const parent = node.parent;
  const asStatement = parent !== undefined && (ts.isExpressionStatement(parent) ||
    ts.isForStatement(parent) && (parent.incrementor === node || parent.initializer === node));
  if (asStatement || !propertyAccessor(access, "get", ctx)) return set;
  if (!isRepeatableReceiver(access.expression)) return set;
  const after = resultAfter ?? ((reread: () => IRNode) => reread());
  return { kind: "Call", callee: { kind: "Identifier", name: NATIVE_SEQUENCE_INTRINSIC, loc }, args: [set, after(read)], loc };
}

/** The typed array globals of the standard library and their runtime classes (features/typedarray). */
export const TYPED_ARRAY_GLOBALS: Record<string, string> = {
  ArrayBuffer: "__ntsc_ArrayBuffer",
  DataView: "__ntsc_DataView",
  Int8Array: "__ntsc_Int8Array",
  Uint8Array: "__ntsc_Uint8Array",
  Uint8ClampedArray: "__ntsc_Uint8ClampedArray",
  Int16Array: "__ntsc_Int16Array",
  Uint16Array: "__ntsc_Uint16Array",
  Int32Array: "__ntsc_Int32Array",
  Uint32Array: "__ntsc_Uint32Array",
  Float32Array: "__ntsc_Float32Array",
  Float64Array: "__ntsc_Float64Array",
};

/** `a[i]` com `a: number[]` e `i: number`: o valor lido e `number` ou `undefined` (fora do array). */
/** O tipo estatico da expressao e exatamente `number` (checker; nada de uniao, `any` ou `undefined` possivel). */
function isExactlyNumberRead(node: ts.Expression, ctx: LoweringContext): boolean {
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  if (!checker || node.pos < 0) return false;
  const type = checker.getTypeAtLocation(node);
  return (type.flags & ts.TypeFlags.Number) !== 0 && !type.isUnion();
}

function isNumberArrayElementRead(node: ts.ElementAccessExpression, ctx: LoweringContext): boolean {
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  if (!checker || node.pos < 0 || !node.argumentExpression) return false;
  const receiver = checker.getNonNullableType(checker.getTypeAtLocation(node.expression));
  if (!checker.isArrayType(receiver)) return false;
  const element = checker.getTypeArguments(receiver as ts.TypeReference)[0];
  if (element === undefined || (element.flags & ts.TypeFlags.Number) === 0) return false;
  return (checker.getTypeAtLocation(node.argumentExpression).flags & ts.TypeFlags.NumberLike) !== 0;
}

/** `_f64`/`_f32` quando TODO membro do tipo estatico e `Float64Array`/`Float32Array` (o emitter usa a lane de double); senao "". */
function typedFloatSuffix(expression: ts.Expression, ctx: LoweringContext): "_f64" | "_f32" | "" {
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  if (!checker || expression.pos < 0) return "";
  const kindOf = (type: ts.Type, depth: number): "_f64" | "_f32" | "" => {
    if (depth > 8) return "";
    if (type.isUnion()) {
      const kinds = type.types.map((member) => kindOf(member, depth + 1));
      const first = kinds[0] ?? "";
      return kinds.every((kind) => kind === first) ? first : "";
    }
    const symbol = type.getSymbol() ?? type.aliasSymbol;
    if (symbol) {
      const name = symbol.getName();
      if (name === "__ntsc_Float64Array") return "_f64";
      if (name === "__ntsc_Float32Array") return "_f32";
      const fromLib = (symbol.declarations ?? []).some((declaration) => declaration.getSourceFile().isDeclarationFile);
      if (fromLib && name === "Float64Array") return "_f64";
      if (fromLib && name === "Float32Array") return "_f32";
    }
    return "";
  };
  return kindOf(checker.getNonNullableType(checker.getTypeAtLocation(expression)), 0);
}

/** Whether an expression's static type is a typed array (or a class extending one, such as Buffer). */
function isTypedArrayExpression(expression: ts.Expression, ctx: LoweringContext): boolean {
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  if (!checker || expression.pos < 0) return false;
  const type = checker.getNonNullableType(checker.getTypeAtLocation(expression));
  return typeIsTypedArray(type, checker, 0);
}

/**
 * The value of `node` as something to iterate: a typed array keeps its elements outside the heap, so whoever
 * walks a list (a spread, a pattern, Array.from) gets them as an array, `__ntsc_typed_values`. Of a
 * union, one member is enough: the runtime gives back what is already an array.
 */
function typedArrayValues(node: ts.Node, value: IRNode, ctx: LoweringContext): IRNode {
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  if (!checker || node.pos < 0) return value;
  const type = checker.getTypeAtLocation(node);
  const whole = checker.getNonNullableType(checker.getBaseConstraintOfType(type) ?? type);
  const members = whole.isUnion() ? whole.types : [whole];
  return members.some((member) => typeIsTypedArray(member, checker, 0)) ? typedCall("__ntsc_typed_values", [value], getLoc(node)) : value;
}

/** What a value can be, one type for each, without `null` and `undefined`. Empty with no type to ask. */
function typeMembers(node: ts.Node, ctx: LoweringContext): readonly ts.Type[] {
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  if (!checker || node.pos < 0) return [];
  const type = checker.getTypeAtLocation(node);
  const whole = checker.getNonNullableType(checker.getBaseConstraintOfType(type) ?? type);
  return whole.isUnion() ? whole.types : [whole];
}

/** How a value is walked, in a program that writes an iterator; in any other, as its collection. */
function walkOf(node: ts.Node, ctx: LoweringContext): WalkKind {
  const checker = ctx.ownIterators === true ? ctx.checkerByFile?.get(ctx.sourceFile.fileName) : undefined;
  if (checker === undefined) return "none";
  const members = typeMembers(node, ctx), walk = walkKind(members, checker);
  if (walk === "open" && members.some((member) => (member.flags & ts.TypeFlags.StringLike) !== 0)) {
    throw new Error(`[lower] ${getErrorLoc(node, ctx)}: uma string ou um valor com iterador próprio não se percorrem do mesmo jeito; separe os dois com \`typeof valor === "string"\``);
  }
  return walk;
}

/** How many values an array pattern asks for; a rest asks for all of them (-1). */
function namedElements(elements: ts.NodeArray<ts.ArrayBindingElement | ts.Expression>): number {
  return elements.some((element) => ts.isSpreadElement(element) || (ts.isBindingElement(element) && element.dotDotDotToken !== undefined)) ? -1 : elements.length;
}

/** The values of `node` as a list, where the runtime or the pattern takes one: at most `count`, when what gives them has to be asked for each. */
function listedValues(node: ts.Node, value: IRNode, ctx: LoweringContext, count = -1): IRNode {
  const listed = collectionValues(node, value, ctx);
  return walkOf(node, ctx) === "none" ? listed : typedCall(ITERATOR_RUNTIME.take, [listed, { kind: "Literal", value: count }], getLoc(node));
}

/** An argument, listed for a function of the library that would walk it by index. */
function lowerArgument(arg: ts.Expression, ctx: LoweringContext): IRNode {
  const value = lowerExpression(arg, ctx), checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  return checker !== undefined && walkOf(arg, ctx) !== "none" && entersLibraryWalk(arg, checker) ? listedValues(arg, value, ctx) : value;
}

/**
 * The same for a `Map`, a `Set` and their iterators where the values are taken as a list: a spread, an array pattern and `Array.from`.
 * `for...of` walks them in place.
 */
function collectionValues(node: ts.Node, value: IRNode, ctx: LoweringContext): IRNode {
  const members = typeMembers(node, ctx);
  if (members.length === 0) return value;
  let listed = typedArrayValues(node, value, ctx);
  if (nodeMayBeString(ctx.checkerByFile?.get(ctx.sourceFile.fileName), node)) listed = typedCall(NATIVE_TEXT_POINTS, [listed], getLoc(node));
  if (members.some((member) => isNativeModuleType(member, ["Map", "NativeMapIterator"], "native:map"))) listed = typedCall(NATIVE_TS_MAP_INTRINSICS.toArray, [listed], getLoc(node));
  if (members.some((member) => isNativeModuleType(member, ["Set", "NativeSetIterator"], "native:set"))) listed = typedCall(NATIVE_TS_SET_INTRINSICS.toArray, [listed], getLoc(node));
  return listed;
}

/** `map.keys()` and its siblings, written in the loop itself: nothing else holds that iterator. */
function makesCollectionIterator(node: ts.Expression, ctx: LoweringContext): boolean {
  if (ts.isParenthesizedExpression(node)) return makesCollectionIterator(node.expression, ctx);
  return ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.questionDotToken === undefined &&
    typeMembers(node.expression.expression, ctx).every((member) => isNativeModuleType(member, ["Map"], "native:map") || isNativeModuleType(member, ["Set"], "native:set"));
}

/**
 * What `for...of` walks when it is a `Map`, a `Set` or an iterator of one, told by its type: an indexed loop finds no `length` in any of them, and
 * walked nothing. A typed array and a value that may be of more than one kind (`Set<string> | string[]`) are asked at each turn (`liveLoop`).
 */
function lowerCollectionLoop(node: ts.ForOfStatement, collection: IRNode, variable: string, body: TopLevelStmt[], ctx: LoweringContext): TopLevelStmt | null {
  // The place is the loop's: at the place of the expression, the iterator would be taken for the collection it comes from.
  const members = typeMembers(node.expression, ctx), loc = getLoc(node);
  if (members.length === 0) return null;
  for (const [names, module, collectionName, iteratorName] of [
    [NATIVE_TS_MAP_INTRINSICS, "native:map", "Map", "NativeMapIterator"], [NATIVE_TS_SET_INTRINSICS, "native:set", "Set", "NativeSetIterator"],
  ] as const) {
    if (members.every((member) => isNativeModuleType(member, [collectionName], module))) {
      return { kind: "forOf", variable, iterable: typedCall(collectionName === "Map" ? names.entries : names.values, [collection], loc), body };
    }
    if (!members.every((member) => isNativeModuleType(member, [iteratorName], module))) continue;
    if (makesCollectionIterator(node.expression, ctx)) return null;
    return collectionIteratorLoop({ iterator: collection, names, variable, body, ctx, loc });
  }
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  const isKind = (names: readonly string[], module: string) => (member: ts.Type): boolean => isNativeModuleType(member, names, module);
  const isMap = isKind(["Map", "NativeMapIterator"], "native:map"), isSet = isKind(["Set", "NativeSetIterator"], "native:set");
  const isText = typeIsString;
  const isTyped = (member: ts.Type): boolean => checker !== undefined && typeIsTypedArray(member, checker, 0);
  const kinds = {
    map: members.some(isMap), set: members.some(isSet), text: members.some(isText), typed: members.some(isTyped) ? typedFloatSuffix(node.expression, ctx) : null,
    list: members.some((member) => !isMap(member) && !isSet(member) && !isText(member) && !isTyped(member)),
  };
  if (!kinds.map && !kinds.set && !kinds.text && kinds.typed === null) return null;
  return liveLoop({ kinds, value: collection, variable, body, id: ctx.state.nextEnvId++, loc });
}

function collectionIteratorLoop(params: {
  iterator: IRNode;
  names: { readonly iterMore: string; readonly iterTake: string };
  variable: string;
  body: TopLevelStmt[];
  ctx: LoweringContext;
  loc: SourceLoc | undefined;
}): TopLevelStmt {
  const { names, loc } = params, held = `__ntsc_loop_walk_${params.ctx.state.nextEnvId++}`;
  const read: IRNode = { kind: "Identifier", name: held, loc };
  return {
    kind: "for",
    init: [{ kind: "decl", name: held, initializer: params.iterator }],
    condition: typedCall(names.iterMore, [read], loc),
    update: null,
    body: [{ kind: "decl", name: params.variable, initializer: typedCall(names.iterTake, [read], loc) }, ...params.body],
    loc,
  };
}

/** `Array.from` of the language. */
function isArrayFrom(callee: ts.Expression, ctx: LoweringContext): boolean {
  return ts.isPropertyAccessExpression(callee) && callee.name.text === "from" && ts.isIdentifier(callee.expression) &&
    callee.expression.text === "Array" && isLibGlobal(callee.expression, ctx);
}

const TYPED_ARRAY_UPDATE_OPS: Partial<Record<ts.SyntaxKind, number>> = {
  [ts.SyntaxKind.PlusEqualsToken]: 0,
  [ts.SyntaxKind.MinusEqualsToken]: 1,
  [ts.SyntaxKind.AsteriskEqualsToken]: 2,
  [ts.SyntaxKind.SlashEqualsToken]: 3,
  [ts.SyntaxKind.PercentEqualsToken]: 4,
  [ts.SyntaxKind.AmpersandEqualsToken]: 5,
  [ts.SyntaxKind.BarEqualsToken]: 6,
  [ts.SyntaxKind.CaretEqualsToken]: 7,
  [ts.SyntaxKind.LessThanLessThanEqualsToken]: 8,
  [ts.SyntaxKind.GreaterThanGreaterThanEqualsToken]: 9,
  [ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken]: 10,
  [ts.SyntaxKind.AsteriskAsteriskEqualsToken]: 11,
  [ts.SyntaxKind.QuestionQuestionEqualsToken]: 12,
  [ts.SyntaxKind.BarBarEqualsToken]: 13,
  [ts.SyntaxKind.AmpersandAmpersandEqualsToken]: 14,
};

/** A use of `Intl`, or null: the plan of `features/intl` with the expressions of the program in it. */
function lowerIntl(node: ts.Node, ctx: LoweringContext): IRNode | null {
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName), plan = checker === undefined || node.pos < 0 ? null : intlPlan(node, checker), loc = getLoc(node);
  const callOf = ({ runtime, args }: IntlPlan): IRNode => typedCall(runtime, args.map((one): IRNode => {
    if (one === undefined) return { kind: "UndefinedLiteral", loc };
    if (typeof one === "string") return { kind: "StringLiteral", value: one, loc };
    if (typeof one === "number") return { kind: "Literal", value: one, loc };
    return isPlan(one) ? callOf(one) : lowerExpression(one, ctx);
  }), loc);
  return plan === null ? null : callOf(plan);
}

function typedCall(name: string, args: IRNode[], loc: SourceLoc | undefined): IRNode {
  return { kind: "Call", callee: { kind: "Identifier", name, loc }, args, loc };
}

/** A call of an element function of the typed array `expression`, with what its static type proves of the elements. */
function elementCall(name: string, expression: ts.Expression, args: IRNode[], ctx: LoweringContext, loc: SourceLoc | undefined): IRNode {
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  const typedElement = checker === undefined || expression.pos < 0
    ? "any" : typedElementKind(checker.getNonNullableType(checker.getTypeAtLocation(expression)), checker);
  return { kind: "Call", callee: { kind: "Identifier", name, loc }, args, typedElement, loc };
}

/**
 * `a[i]`, `a[i] = v`, `a[i] op= v`, `a[i]++` on a typed array: the element
 * functions of the typed array runtime (bytes with the element type's conversion).
 */
function lowerTypedArrayElementAccess(node: ts.Expression, ctx: LoweringContext): IRNode | null {
  const loc = getLoc(node);
  const typedTarget = (target: ts.Expression): ts.ElementAccessExpression | null => {
    let inner = target;
    while (ts.isParenthesizedExpression(inner) || ts.isNonNullExpression(inner)) inner = inner.expression;
    if (!ts.isElementAccessExpression(inner) || !inner.argumentExpression) return null;
    return isTypedArrayExpression(inner.expression, ctx) ? inner : null;
  };
  if (ts.isElementAccessExpression(node)) {
    const access = typedTarget(node);
    if (access === null) return null;
    return elementCall("__ntsc_typed_get" + typedFloatSuffix(access.expression, ctx), access.expression, [lowerExpression(access.expression, ctx), lowerExpression(access.argumentExpression, ctx)], ctx, loc);
  }
  if (ts.isBinaryExpression(node)) {
    const operator = node.operatorToken.kind;
    const update = TYPED_ARRAY_UPDATE_OPS[operator];
    if (operator !== ts.SyntaxKind.EqualsToken && update === undefined) return null;
    const access = typedTarget(node.left);
    if (access === null) return null;
    const object = lowerExpression(access.expression, ctx);
    const index = lowerExpression(access.argumentExpression, ctx);
    const value = lowerExpression(node.right, ctx);
    const floatSuffix = typedFloatSuffix(access.expression, ctx);
    if (update !== undefined && isLogicalCode(update) && keepsBothSides(object, index, node.right)) {
      const read = elementCall("__ntsc_typed_get", access.expression, [object, index], ctx, loc);
      return logicalNode(update, read, elementCall("__ntsc_typed_set", access.expression, [object, index, value], ctx, loc), loc);
    }
    if (operator === ts.SyntaxKind.EqualsToken) return elementCall("__ntsc_typed_set" + floatSuffix, access.expression, [object, index, value], ctx, loc);
    return elementCall("__ntsc_typed_update" + (update! <= 3 ? floatSuffix : ""), access.expression, [object, index, { kind: "Literal", value: update!, loc }, value], ctx, loc);
  }
  if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
    (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken)) {
    const access = typedTarget(node.operand);
    if (access === null) return null;
    return elementCall("__ntsc_typed_incdec" + typedFloatSuffix(access.expression, ctx), access.expression, [
      lowerExpression(access.expression, ctx),
      lowerExpression(access.argumentExpression, ctx),
      { kind: "Literal", value: node.operator === ts.SyntaxKind.PlusPlusToken ? 1 : -1, loc },
      { kind: "BooleanLiteral", value: ts.isPrefixUnaryExpression(node), loc },
    ], ctx, loc);
  }
  return null;
}

/** The primitive wrapper constructors the language has no objects for. */
/** What answers `value instanceof X` for a class that is not one at run time: the runtime that makes its objects knows them. */
function nativeClassTest(right: ts.Expression, ctx: LoweringContext): string | null {
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  if (checker === undefined || right.pos < 0 || !ts.isIdentifier(right)) return null;
  if (right.text === "Promise" && isLibGlobal(right, ctx)) return NATIVE_TS_ASYNC_INTRINSICS.isTask;
  const type = checker.getTypeAtLocation(right);
  if (isNativeModuleType(type, ["Map"], "native:map")) return NATIVE_TS_MAP_INTRINSICS.isMap;
  if (isNativeModuleType(type, ["Set"], "native:set")) return NATIVE_TS_SET_INTRINSICS.isSet;
  return isNativeModuleType(type, ["Date"], "native:date") ? "__ntsc_date_is_date" : null;
}

const PRIMITIVE_WRAPPER_NAMES: ReadonlySet<string> = new Set(["String", "Number", "Boolean"]);

const GLOBAL_RUNTIME_CALLS: Record<string, string> = {
  Number: "__ntsc_to_number",
  parseInt: "__ntsc_parse_int",
  parseFloat: "__ntsc_parse_float",
  isNaN: "__ntsc_is_nan",
  isFinite: "__ntsc_is_finite",
  encodeURIComponent: "__ntsc_encode_uri_component",
  encodeURI: "__ntsc_encode_uri",
  decodeURIComponent: "__ntsc_decode_uri_component",
  decodeURI: "__ntsc_decode_uri",
  // A unique value whose typeof is "symbol" (globals runtime, KNOWN_ISSUES §226).
  Symbol: "__ntsc_symbol_create",
};
/**
 * The global functions as values (`xs.map(Number)`, `.filter(Boolean)`,
 * `.map(parseInt)`): the runtime function their call lowers to.
 */
export const GLOBAL_FUNCTION_VALUES: Record<string, string> = {
  ...GLOBAL_RUNTIME_CALLS,
  String: "__ntsc_string_of",
  Boolean: "__ntsc_boolean_of",
};

/** An identifier read as a value: not a callee, not `X.member`'s object, not a type. */
export function isGlobalFunctionValuePosition(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (!parent || !ts.isExpression(node)) return false;
  if ((ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.expression === node) return false;
  if ((ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) && parent.expression === node) return false;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false;
  if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword && parent.right === node) return false;
  if (ts.isTypeReferenceNode(parent) || ts.isExpressionWithTypeArguments(parent) || ts.isTypeQueryNode(parent) || ts.isQualifiedName(parent)) return false;
  if (ts.isPropertyAssignment(parent) && parent.name === node) return false;
  if (ts.isShorthandPropertyAssignment(parent)) return false;
  if (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent)) return false;
  return true;
}

export const OBJECT_STATIC_CALLS: Record<string, string> = {
  keys: "__ntsc_object_keys",
  values: "__ntsc_object_values",
  entries: "__ntsc_object_entries",
  assign: "__ntsc_object_assign",
  // features/globals/runtime/own-property.ts
  hasOwn: "__ntsc_object_has_own_property",
  is: "__ntsc_object_is",
  // features/globals/runtime/frozen.ts
  freeze: "__ntsc_object_freeze",
  // features/globals/runtime/group-by.ts
  groupBy: "__ntsc_object_group_by",
  create: "__ntsc_object_create_null",
  getPrototypeOf: "__ntsc_prototype_of",
  setPrototypeOf: "__ntsc_set_prototype",
  // A write (features/globals/object-forms.ts).
  defineProperty: NATIVE_SEQUENCE_INTRINSIC,
  fromEntries: "__ntsc_object_from_entries",
};
/** The Promise object API of the async runtime (a promise is an async task). */
export const PROMISE_STATIC_CALLS: Record<string, string> = {
  resolve: "__ntsc_promise_resolve",
  reject: "__ntsc_promise_reject",
  all: "__ntsc_promise_all",
  allSettled: "__ntsc_promise_all_settled",
  race: "__ntsc_promise_race",
  any: "__ntsc_promise_any",
  withResolvers: "__ntsc_promise_with_resolvers",
};
export const PROMISE_METHOD_CALLS: Record<string, string> = {
  then: "__ntsc_promise_then",
  catch: "__ntsc_promise_catch",
  finally: "__ntsc_promise_finally",
};
export const PROMISE_NEW_CALL = "__ntsc_promise_new";
/** The arguments of each runtime call before the one that says where the program wrote it, for a rejection that nobody handles. */
const PROMISE_PLACE_INDEX: Record<string, number> = {
  __ntsc_promise_new: 1,
  __ntsc_promise_reject: 1,
  __ntsc_promise_any: 1,
  __ntsc_promise_with_resolvers: 0,
  __ntsc_promise_then: 3,
  __ntsc_promise_catch: 2,
  __ntsc_promise_finally: 2,
};

function promiseCall(name: string, args: IRNode[], loc: SourceLoc | undefined): IRCall {
  const index = PROMISE_PLACE_INDEX[name], place = sourcePlace(loc);
  const full = [...args];
  if (index !== undefined && place !== "" && full.length <= index) {
    while (full.length < index) full.push({ kind: "UndefinedLiteral", loc });
    full.push({ kind: "StringLiteral", value: place, loc });
  }
  return { kind: "Call", callee: { kind: "Identifier", name, loc }, args: full, loc };
}

/**
 * The object and the key of `o.hasOwnProperty(key)`, when it is the one of the standard library, or of `Object.prototype.hasOwnProperty.call(o, key)`;
 * null for any other call.
 */
export function ownPropertyQuestion(node: ts.CallExpression, checker: ts.TypeChecker | undefined): { object: ts.Expression; key: ts.Expression } | null {
  if (checker === undefined || node.pos < 0 || !ts.isPropertyAccessExpression(node.expression) || node.arguments.some(ts.isSpreadElement)) return null;
  const isLib = (name: ts.Node): boolean => checker.getSymbolAtLocation(name)?.declarations?.some((declaration) => declaration.getSourceFile().hasNoDefaultLib) === true;
  const { name, expression: object } = node.expression, [first, second] = node.arguments;
  if (name.text === "hasOwnProperty") return node.arguments.length === 1 && first !== undefined && isLib(name) ? { object, key: first } : null;
  if (name.text !== "call" || node.arguments.length !== 2 || first === undefined || second === undefined || !isObjectPrototypeMember(object, "hasOwnProperty") || !isLib(object.name)) return null;
  return { object: first, key: second };
}

/** `Object.prototype.<name>`, as it is written. */
export function isObjectPrototypeMember(node: ts.Expression, name: string): node is ts.PropertyAccessExpression {
  return ts.isPropertyAccessExpression(node) && node.name.text === name && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "prototype" &&
    ts.isIdentifier(node.expression.expression) && node.expression.expression.text === "Object";
}

/** `String.raw` before a template, of the standard library: the text as it is written, joined where it is. */
export function isRawTemplate(node: ts.TaggedTemplateExpression, checker: ts.TypeChecker | undefined): boolean {
  return ts.isPropertyAccessExpression(node.tag) && node.tag.name.text === "raw" && ts.isIdentifier(node.tag.expression) && node.tag.expression.text === "String" &&
    checker?.getSymbolAtLocation(node.tag.name)?.declarations?.some((declaration) => declaration.getSourceFile().hasNoDefaultLib) === true;
}

/** Whether the expression's type is the standard library's Promise (or PromiseLike). */
/** The type a value has where it is read: before a `.` it is there, since the chain asked (`lowerOptionalChain`) or the checker proved it. */
export function readTypeOf(expression: ts.Expression, checker: ts.TypeChecker): ts.Type {
  const said = checker.getTypeAtLocation(expression), type = checker.getBaseConstraintOfType(said) ?? said, parent = expression.parent;
  return (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) && parent.expression === expression ? checker.getNonNullableType(type) : type;
}

function expressionIsPromise(expression: ts.Expression, ctx: LoweringContext): boolean {
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  if (!checker || expression.pos < 0) return false;
  return typeIsLibPromise(readTypeOf(expression, checker));
}

/** `error.toString`, of an error of the language or of a class that extends one and has no `toString` of its own. */
export function isLibErrorToString(callee: ts.PropertyAccessExpression, checker: ts.TypeChecker | undefined): boolean {
  if (checker === undefined || callee.pos < 0) return false;
  const type = readTypeOf(callee.expression, checker), base = checker.getBaseConstraintOfType(type) ?? type;
  const isLib = (symbol: ts.Symbol | undefined): boolean => symbol?.declarations?.some((declaration) => declaration.getSourceFile().hasNoDefaultLib) === true;
  const isError = (one: ts.Type): boolean => isLib(one.symbol) && one.symbol.name.endsWith("Error") ||
    one.isClassOrInterface() && (checker.getBaseTypes(one) ?? []).some(isError);
  return isLib(checker.getSymbolAtLocation(callee.name)) && (base.isUnion() ? base.types : [base]).every(isError);
}

export function typeIsLibPromise(type: ts.Type): boolean {
  const symbol = type.getSymbol() ?? type.aliasSymbol;
  if (!symbol || (symbol.name !== "Promise" && symbol.name !== "PromiseLike")) return false;
  return (symbol.declarations ?? []).some((declaration) => declaration.getSourceFile().hasNoDefaultLib);
}

export const STRING_STATIC_CALLS: Record<string, string> = {
  fromCharCode: "__ntsc_string_from_char_code",
  fromCodePoint: "__ntsc_string_from_code_point",
};
export const NUMBER_STATIC_CALLS: Record<string, string> = {
  isNaN: "__ntsc_number_is_nan",
  isFinite: "__ntsc_number_is_finite",
  isInteger: "__ntsc_number_is_integer",
  isSafeInteger: "__ntsc_number_is_safe_integer",
  parseInt: "__ntsc_parse_int",
  parseFloat: "__ntsc_parse_float",
};
/**
 * A regex literal's pattern as the RegExp source: the text between the
 * slashes, with an escaped `\/` kept (the source keeps the escape).
 */
function regexpLiteralSource(body: string): string {
  return body;
}

function expressionIsRegExp(expression: ts.Expression, ctx: LoweringContext): boolean {
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  if (!checker || expression.pos < 0) return false;
  if (expression.kind === ts.SyntaxKind.RegularExpressionLiteral) return true;
  return typeIs(checker.getTypeAtLocation(expression), (part) => {
    const symbol = part.getSymbol();
    return symbol !== undefined && symbol.getName() === "RegExp" && (symbol.declarations ?? []).some((declaration) => declaration.getSourceFile().hasNoDefaultLib);
  });
}

function expressionIsString(expression: ts.Expression, ctx: LoweringContext): boolean {
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  if (!checker || expression.pos < 0) return false;
  return typeIsString(readTypeOf(expression, checker));
}

/** The regexp runtime's string methods: `match`/`matchAll`/`search` always, `replace`/`replaceAll`/`split` with a RegExp. */
function lowerRegExpStringCall(node: ts.CallExpression, callee: ts.PropertyAccessExpression, ctx: LoweringContext): IRNode | null {
  const method = callee.name.text;
  if (method !== "replace" && method !== "replaceAll" && method !== "split" && method !== "match" && method !== "matchAll" && method !== "search") {
    return null;
  }
  if (!expressionIsString(callee.expression, ctx)) return null;
  const first = node.arguments[0]!;
  const isRegExp = expressionIsRegExp(first, ctx);
  if (!isRegExp && (method === "replace" || method === "replaceAll" || method === "split")) return null;
  const loc = getLoc(node);
  const receiver = lowerExpression(callee.expression, ctx);
  let pattern = lowerExpression(first, ctx);
  if (!isRegExp) {
    // s.match("x") / s.search("x"): a RegExp of the string (matchAll's is global).
    pattern = {
      kind: "Call",
      callee: { kind: "Identifier", name: "__ntsc_RegExp", loc },
      args: method === "matchAll" ? [pattern, { kind: "StringLiteral", value: "g", loc }] : [pattern],
      isNew: true,
      loc,
    };
  }
  const rest = node.arguments.slice(1).map((argument) => lowerExpression(argument, ctx));
  const runtime = method === "replace" || method === "replaceAll"
    ? "__ntsc_regexp_string_replace"
    : `__ntsc_regexp_string_${method === "matchAll" ? "match_all" : method}`;
  const args = [receiver, pattern, ...rest];
  if (method === "replaceAll") args.push({ kind: "BooleanLiteral", value: true, loc });
  return { kind: "Call", callee: { kind: "Identifier", name: runtime, loc }, args, loc };
}

export const NUMBER_METHOD_CALLS: Record<string, string> = {
  toString: "__ntsc_number_to_string_radix",
  toFixed: "__ntsc_number_to_fixed",
  toPrecision: "__ntsc_number_to_precision",
  toExponential: "__ntsc_number_to_exponential",
};

/** Whether an expression's static type is number (or a number literal union). */
/**
 * An operand ToNumber must convert here: its type may be a string, a boolean,
 * null/undefined or an array, or is not known. Other objects keep the unary
 * operator, which the features lower (a Date's `+d` is its time value).
 */
function isToNumberOperand(expression: ts.Expression, ctx: LoweringContext): boolean {
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  if (!checker || expression.pos < 0) return false;
  const said = checker.getTypeAtLocation(expression), type = checker.getBaseConstraintOfType(said) ?? said;
  const members = type.isUnion() ? type.types : [type];
  const converts = (member: ts.Type): boolean =>
    (member.getFlags() & (ts.TypeFlags.StringLike | ts.TypeFlags.BooleanLike | ts.TypeFlags.Null | ts.TypeFlags.Undefined |
      ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0 || checker.isArrayType(member) || checker.isTupleType(member);
  return members.some(converts);
}

/** Calls whose toString/valueOf already got the primitive-or-object dispatch (their object branch lowers as usual). */
const PRIMITIVE_DISPATCHED = new WeakSet<ts.Node>();

/** A union with a string, number, boolean or bigint member and another that is not one (`string | Buffer`). */
function expressionMayBePrimitive(expression: ts.Expression, ctx: LoweringContext): boolean {
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  if (!checker || expression.pos < 0) return false;
  const type = readTypeOf(expression, checker);
  const primitive = ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike | ts.TypeFlags.BigIntLike;
  return type.isUnion() && type.types.some((member) => (member.getFlags() & primitive) !== 0) &&
    type.types.some((member) => (member.getFlags() & primitive) === 0);
}

/** Whether an expression's static type is a union whose members are all string, number, boolean or bigint (literals included). */
function expressionIsPrimitive(expression: ts.Expression, ctx: LoweringContext): boolean {
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  return checker !== undefined && expression.pos >= 0 &&
    (readTypeOf(expression, checker).getFlags() & (ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike)) !== 0;
}

function expressionIsPrimitiveUnion(expression: ts.Expression, ctx: LoweringContext): boolean {
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  if (!checker || expression.pos < 0) return false;
  const type = readTypeOf(expression, checker);
  const primitive = ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike | ts.TypeFlags.BigIntLike;
  return type.isUnion() && type.types.every((member) => (member.getFlags() & primitive) !== 0);
}

/**
 * Dobra `Literal op Literal` com a semantica do ECMAScript (o proprio JS desta maquina avalia, IEEE-754
 * e ToInt32/ToUint32 identicos). So aritmetica e bit a bit; so resultado finito (NaN/Infinity ficam em
 * tempo de execucao). `null` = nao dobra.
 */
function foldNumericBinary(op: ArithmeticOp | BitwiseOp, left: number, right: number): number | null {
  let value: number;
  switch (op) {
    case "add": value = left + right; break;
    case "sub": value = left - right; break;
    case "mul": value = left * right; break;
    case "div": value = left / right; break;
    case "mod": value = left % right; break;
    case "band": value = left & right; break;
    case "bor": value = left | right; break;
    case "bxor": value = left ^ right; break;
    case "shl": value = left << right; break;
    case "shr": value = left >> right; break;
    case "ushr": value = left >>> right; break;
    default: return null;
  }
  return Number.isFinite(value) ? value : null;
}

function expressionIsNumber(expression: ts.Expression, ctx: LoweringContext): boolean {
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  if (!checker || expression.pos < 0) return false;
  const type = readTypeOf(expression, checker);
  return (type.getFlags() & ts.TypeFlags.NumberLike) !== 0 ||
    type.isUnion() && type.types.every((member) => (member.getFlags() & ts.TypeFlags.NumberLike) !== 0);
}

export const MATH_RUNTIME_CALLS: Record<string, string> = {
  random: "__ntsc_math_random",
  abs: "__ntsc_math_abs",
  round: "__ntsc_math_round",
  trunc: "__ntsc_math_trunc",
  sign: "__ntsc_math_sign",
  sqrt: "__ntsc_math_sqrt",
  log: "__ntsc_math_log",
  exp: "__ntsc_math_exp",
  log2: "__ntsc_math_log2",
  log10: "__ntsc_math_log10",
  pow: "__ntsc_math_pow",
  // features/globals/runtime/math.ts
  sin: "__ntsc_math_sin",
  cos: "__ntsc_math_cos",
  tan: "__ntsc_math_tan",
  asin: "__ntsc_math_asin",
  acos: "__ntsc_math_acos",
  atan: "__ntsc_math_atan",
  atan2: "__ntsc_math_atan2",
  cbrt: "__ntsc_math_cbrt",
  hypot: "__ntsc_math_hypot",
  imul: "__ntsc_math_imul",
  clz32: "__ntsc_math_clz32",
  // features/globals/runtime/math-hyperbolic.ts
  sinh: "__ntsc_math_sinh",
  cosh: "__ntsc_math_cosh",
  tanh: "__ntsc_math_tanh",
  asinh: "__ntsc_math_asinh",
  acosh: "__ntsc_math_acosh",
  atanh: "__ntsc_math_atanh",
  expm1: "__ntsc_math_expm1",
  log1p: "__ntsc_math_log1p",
  fround: "__ntsc_math_fround",
};
export const MATH_CONSTANTS: Record<string, number> = {
  PI: Math.PI,
  E: Math.E,
  LN2: Math.LN2,
  LN10: Math.LN10,
  LOG2E: Math.LOG2E,
  LOG10E: Math.LOG10E,
  SQRT2: Math.SQRT2,
  SQRT1_2: Math.SQRT1_2,
};

/** `Number.MAX_SAFE_INTEGER`, `Number.EPSILON`...: literals (the infinities and NaN are their globals). */
export const NUMBER_CONSTANTS: Record<string, number> = {
  MAX_SAFE_INTEGER: Number.MAX_SAFE_INTEGER,
  MIN_SAFE_INTEGER: Number.MIN_SAFE_INTEGER,
  EPSILON: Number.EPSILON,
  MAX_VALUE: Number.MAX_VALUE,
  MIN_VALUE: Number.MIN_VALUE,
};
export const NUMBER_CONSTANT_GLOBALS: Record<string, string> = {
  POSITIVE_INFINITY: "Infinity",
  NEGATIVE_INFINITY: "-Infinity",
  NaN: "NaN",
};

function ownEntry<T>(table: Record<string, T>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined;
}

/**
 * `Math.max(...xs)` / `Math.min(...xs)` fold the run-time list (`__ntsc_math_max_list`: the intrinsic sees only
 * a fixed argument list); `String.fromCharCode(...xs)` places the list into the runtime's rest parameter.
 * Any other global call with a spread takes the generic path.
 */
function lowerSpreadGlobalCall(node: ts.CallExpression, ctx: LoweringContext): IRNode | null {
  const callee = node.expression;
  // s.concat(...parts)
  if (ts.isPropertyAccessExpression(callee) && callee.name.text === "concat" && expressionIsString(callee.expression, ctx)) {
    const loc = getLoc(node), [only] = node.arguments;
    const joined = (list: IRNode): IRNode => ({ kind: "Call", callee: { kind: "Identifier", name: "__ntsc_string_concat_list", loc }, args: [list], loc });
    // One list alone is read where it is.
    if (node.arguments.length === 1 && only !== undefined && ts.isSpreadElement(only)) {
      return { kind: "Binary", op: "add", left: lowerExpression(callee.expression, ctx), right: joined(listedValues(only.expression, lowerIterationSource(only.expression, ctx), ctx)), loc };
    }
    return joined(lowerSpreadList([callee.expression, ...node.arguments], ctx, loc));
  }
  if (!ts.isPropertyAccessExpression(callee) || !ts.isIdentifier(callee.expression) ||
    !isLibGlobal(callee.expression, ctx)) return null;
  const loc = getLoc(node);
  const method = callee.name.text;
  if (callee.expression.text === "Math" && (method === "max" || method === "min")) {
    return {
      kind: "Call",
      callee: { kind: "Identifier", name: method === "max" ? NATIVE_MATH_MAX_LIST : NATIVE_MATH_MIN_LIST, loc },
      args: [lowerSpreadList(node.arguments, ctx, loc)],
      loc,
    };
  }
  const stringStatic = callee.expression.text === "String" ? ownEntry(STRING_STATIC_CALLS, method) : undefined;
  if (stringStatic === undefined) return null;
  return {
    kind: "Call",
    callee: { kind: "Identifier", name: stringStatic, loc },
    args: [lowerSpreadList(node.arguments, ctx, loc)],
    spreadArgs: true,
    loc,
  };
}

/**
 * Calls of the global conversion and number functions (native:globals):
 * `String(x)` is `"" + x`, `Boolean(x)` is `!!x`, the others call their runtime function.
 */
function lowerGlobalCall(node: ts.CallExpression, ctx: LoweringContext): IRNode | null {
  if (node.arguments.some((arg) => ts.isSpreadElement(arg))) return lowerSpreadGlobalCall(node, ctx);
  const loc = getLoc(node);
  const args = (): IRNode[] => node.arguments.map((arg) => lowerArgument(arg, ctx));
  const call = (name: string): IRNode => ({ kind: "Call", callee: { kind: "Identifier", name, loc }, args: args(), loc });
  const callee = node.expression;
  if (ts.isIdentifier(callee)) {
    // queueMicrotask: a global of ts-native-types (not of the lib), on the async runtime's queue.
    if (callee.text === "queueMicrotask" && resolveBinding(ctx.lexical, callee.text).kind === "free") {
      const declaration = ctx.checkerByFile?.get(ctx.sourceFile.fileName)?.getSymbolAtLocation(callee)?.declarations?.[0];
      if (declaration !== undefined && declaration.getSourceFile().isDeclarationFile) return call("__ntsc_queue_microtask");
    }
    const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName), copied = node.arguments[0];
    if (copied !== undefined && checker !== undefined && isStructuredClone(node, checker)) {
      return typedCall("__ntsc_structured_clone", [...args(), { kind: "BooleanLiteral", value: mayHoldObjectKeys(checker.getTypeAtLocation(copied), checker), loc }], loc);
    }
    if (!isLibGlobal(callee, ctx)) return null;
    if (callee.text === "String") {
      const first = node.arguments[0];
      if (first === undefined) return { kind: "StringLiteral", value: "", loc };
      return { kind: "Binary", op: "add", left: { kind: "StringLiteral", value: "", loc }, right: lowerExpression(first, ctx), loc };
    }
    if (callee.text === "Boolean") {
      const first = node.arguments[0];
      if (first === undefined) return { kind: "BooleanLiteral", value: false, loc };
      return { kind: "Unary", op: "not", operand: { kind: "Unary", op: "not", operand: lowerExpression(first, ctx), loc }, loc };
    }
    if (callee.text === "Number" && node.arguments.length === 0) return { kind: "Literal", value: 0, loc };
    const runtime = ownEntry(GLOBAL_RUNTIME_CALLS, callee.text);
    return runtime ? call(runtime) : null;
  }
  // Symbol.for(key) / Symbol.keyFor(symbol): the global symbol registry of the globals runtime.
  if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && callee.expression.text === "Symbol" &&
    (callee.name.text === "for" || callee.name.text === "keyFor") && isLibGlobal(callee.expression, ctx)) {
    return call(callee.name.text === "for" ? "__ntsc_symbol_for" : "__ntsc_symbol_key_for");
  }
  // s.replace(re, r), s.match(re), s.split(re)...: the regexp runtime when the argument is a RegExp.
  if (ts.isPropertyAccessExpression(callee) && node.arguments.length > 0) {
    const regexpCall = lowerRegExpStringCall(node, callee, ctx);
    if (regexpCall !== null) return regexpCall;
  }
  // s.concat(a, b): the joins that `+` makes, each argument evaluated once and in order.
  if (ts.isPropertyAccessExpression(callee) && callee.name.text === "concat" && expressionIsString(callee.expression, ctx)) {
    return args().reduce((left, right): IRNode => ({ kind: "Binary", op: "add", left, right, loc }), lowerExpression(callee.expression, ctx));
  }
  // o.hasOwnProperty(key), and `Object.prototype.hasOwnProperty.call(o, key)`: what Object.hasOwn(o, key) answers. A type with a method of that name keeps it.
  if (ts.isPropertyAccessExpression(callee)) {
    const owner = ownPropertyQuestion(node, ctx.checkerByFile?.get(ctx.sourceFile.fileName));
    if (owner !== null) return { kind: "Call", callee: { kind: "Identifier", name: "__ntsc_object_has_own_property", loc }, args: [lowerExpression(owner.object, ctx), lowerExpression(owner.key, ctx)], loc };
  }
  // s.toString() / s.valueOf() of a string: the string itself.
  if (ts.isPropertyAccessExpression(callee) && node.arguments.length === 0 &&
    (callee.name.text === "toString" || callee.name.text === "valueOf") && expressionIsString(callee.expression, ctx)) {
    return lowerExpression(callee.expression, ctx);
  }
  // p.then(a, b), p.catch(f), p.finally(f) on a Promise: the async runtime's.
  if (ts.isPropertyAccessExpression(callee)) {
    const promiseMethod = ownEntry(PROMISE_METHOD_CALLS, callee.name.text);
    if (promiseMethod && expressionIsPromise(callee.expression, ctx)) {
      return promiseCall(promiseMethod, [lowerExpression(callee.expression, ctx), ...args()], loc);
    }
  }
  // x.toString() / x.valueOf() on a union of primitives (string | number | boolean...):
  // the primitive's own methods, i.e. ToString(x) and x itself. A dynamic method
  // call found no function on a primitive (KNOWN_ISSUES §203).
  if (ts.isPropertyAccessExpression(callee) && node.arguments.length === 0 &&
    (callee.name.text === "toString" || callee.name.text === "valueOf") && expressionIsPrimitiveUnion(callee.expression, ctx)) {
    const receiver = lowerExpression(callee.expression, ctx);
    if (callee.name.text === "valueOf") return receiver;
    return { kind: "Binary", op: "add", left: { kind: "StringLiteral", value: "", loc }, right: receiver, loc };
  }
  // error.toString(): "Name: message", as in a template. A class with its own `toString` keeps it.
  if (ts.isPropertyAccessExpression(callee) && node.arguments.length === 0 && callee.name.text === "toString" && isLibErrorToString(callee, ctx.checkerByFile?.get(ctx.sourceFile.fileName))) {
    return { kind: "Binary", op: "add", left: { kind: "StringLiteral", value: "", loc }, right: lowerExpression(callee.expression, ctx), loc };
  }
  // n.valueOf() / b.valueOf(): the number or the boolean itself.
  if (ts.isPropertyAccessExpression(callee) && node.arguments.length === 0 && callee.name.text === "valueOf" && expressionIsPrimitive(callee.expression, ctx)) {
    return lowerExpression(callee.expression, ctx);
  }
  // The same on a union of primitives and objects (`string | Buffer`): the
  // primitive's own when the value is one, else the object's method. The
  // receiver is read again, so only a repeatable one (an identifier, a member chain).
  if (ts.isPropertyAccessExpression(callee) && node.arguments.length === 0 &&
    (callee.name.text === "toString" || callee.name.text === "valueOf") && !PRIMITIVE_DISPATCHED.has(node) &&
    isRepeatableReceiver(callee.expression) && expressionMayBePrimitive(callee.expression, ctx)) {
    PRIMITIVE_DISPATCHED.add(node);
    const objectCall = lowerExpression(node, ctx);
    const receiver = (): IRNode => lowerExpression(callee.expression, ctx);
    const typeIs = (name: string): IRNode => ({
      kind: "Binary", op: "strictEq",
      left: { kind: "Unary", op: "typeof", operand: receiver(), loc },
      right: { kind: "StringLiteral", value: name, loc }, loc,
    });
    const primitive: IRNode = callee.name.text === "valueOf"
      ? receiver()
      : { kind: "Binary", op: "add", left: { kind: "StringLiteral", value: "", loc }, right: receiver(), loc };
    return {
      kind: "Conditional",
      condition: { kind: "Binary", op: "or", left: typeIs("object"), right: typeIs("function"), loc },
      consequent: objectCall,
      alternate: primitive,
      loc,
    };
  }
  const intl = lowerIntl(node, ctx);
  if (intl !== null) return intl;
  // n.toString(radix), n.toFixed(d), n.toPrecision(p), n.toExponential(d) on a number.
  if (ts.isPropertyAccessExpression(callee)) {
    const method = ownEntry(NUMBER_METHOD_CALLS, callee.name.text);
    if (method && expressionIsNumber(callee.expression, ctx)) {
      const receiver = lowerExpression(callee.expression, ctx);
      if (callee.name.text === "toString" && node.arguments.length === 0) {
        return { kind: "Binary", op: "add", left: { kind: "StringLiteral", value: "", loc }, right: receiver, loc };
      }
      return { kind: "Call", callee: { kind: "Identifier", name: method, loc }, args: [receiver, ...args()], loc };
    }
  }
  // Map.groupBy(items, keyOf), of native:map.
  if (isMapGroupBy(node, ctx.checkerByFile?.get(ctx.sourceFile.fileName))) {
    const [items, keyOf] = node.arguments;
    if (items !== undefined && keyOf !== undefined) {
      return typedCall(NATIVE_TS_MAP_INTRINSICS.groupBy, [listedValues(items, lowerIterationSource(items, ctx), ctx), lowerArgument(keyOf, ctx)], loc);
    }
  }
  if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && isLibGlobal(callee.expression, ctx)) {
    if (callee.expression.text === "Number") {
      const runtime = ownEntry(NUMBER_STATIC_CALLS, callee.name.text);
      return runtime ? call(runtime) : null;
    }
    if (callee.expression.text === "Math") {
      const runtime = ownEntry(MATH_RUNTIME_CALLS, callee.name.text);
      return runtime ? call(runtime) : null;
    }
    if (callee.expression.text === "Object") {
      const runtime = ownEntry(OBJECT_STATIC_CALLS, callee.name.text);
      const [items, keyOf] = node.arguments;
      const operands = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
      if (callee.name.text === "is" && node.arguments.length === 2 && operands !== undefined && (neverZeroOrNaN(items!, operands) || neverZeroOrNaN(keyOf!, operands))) {
        return { kind: "Binary", op: "strictEq", left: lowerExpression(items!, ctx), right: lowerExpression(keyOf!, ctx), loc };
      }
      if (callee.name.text === "groupBy" && items !== undefined && keyOf !== undefined) {
        const list = listedValues(items, lowerIterationSource(items, ctx), ctx);
        return { kind: "Call", callee: { kind: "Identifier", name: OBJECT_STATIC_CALLS.groupBy!, loc }, args: [list, lowerArgument(keyOf, ctx)], loc };
      }
      if (callee.name.text === "assign" && ctx.freezing?.has(ctx.sourceFile.fileName) === true && items !== undefined) {
        const held: IRIdentifier = { kind: "Identifier", name: `__ntsc_held_${ctx.state.nextEnvId++}`, loc };
        ctx.lexical.temporaries.push(held.name);
        const sources = node.arguments.slice(1).map((source): IRNode => typedCall("__ntsc_frozen_source", [{ ...held }, lowerArgument(source, ctx)], loc));
        return typedCall(NATIVE_SEQUENCE_INTRINSIC, [
          { kind: "Assignment", op: "assign", target: held, value: lowerArgument(items, ctx), loc }, typedCall(OBJECT_STATIC_CALLS.assign!, [{ ...held }, ...sources], loc),
        ], loc);
      }
      const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
      if (callee.name.text === "create") return typedCall(OBJECT_STATIC_CALLS.create!, [], loc);
      if (callee.name.text === "getPrototypeOf" && items !== undefined) {
        return typedCall(OBJECT_STATIC_CALLS.getPrototypeOf!, [lowerArgument(items, ctx), { kind: "BooleanLiteral", value: checker !== undefined && mayBeInstance(checker.getTypeAtLocation(items)), loc }], loc);
      }
      if (callee.name.text === "setPrototypeOf" && items !== undefined && checker !== undefined) {
        const read = readSetPrototype(node, checker);
        if (typeof read !== "string" && read.form === "same") return lowerExpression(items, ctx);
      }
      if (callee.name.text === "defineProperty" && checker !== undefined) return lowerDefineProperty(node, checker, ctx);
      return runtime ? call(runtime) : null;
    }
    if (callee.expression.text === "String") {
      const runtime = ownEntry(STRING_STATIC_CALLS, callee.name.text);
      return runtime ? call(runtime) : null;
    }
    if (callee.expression.text === "Promise") {
      const runtime = ownEntry(PROMISE_STATIC_CALLS, callee.name.text);
      return runtime ? promiseCall(runtime, args(), loc) : null;
    }
  }
  return null;
}

/** No value of the expression is 0, -0 or NaN: `Object.is` with it is `===`. */
function neverZeroOrNaN(node: ts.Expression, checker: ts.TypeChecker): boolean {
  if (ts.isSpreadElement(node)) return false;
  const type = checker.getTypeAtLocation(node), apart = ts.TypeFlags.StringLike | ts.TypeFlags.BooleanLike | ts.TypeFlags.Undefined | ts.TypeFlags.Null | ts.TypeFlags.Object;
  return (type.isUnion() ? type.types : [type]).every((part) => (part.isNumberLiteral() ? part.value !== 0 : (part.flags & apart) !== 0));
}

/** `Object.defineProperty(o, "k", { value })`: `o.k = value`, and the result is `o`. */
function lowerDefineProperty(node: ts.CallExpression, checker: ts.TypeChecker, ctx: LoweringContext): IRNode | null {
  const read = readDefineProperty(node, checker), loc = getLoc(node);
  if (typeof read === "string") return null;
  const held: IRIdentifier = { kind: "Identifier", name: `__ntsc_held_${ctx.state.nextEnvId++}`, loc };
  ctx.lexical.temporaries.push(held.name);
  const value = lowerExpression(read.value, ctx), asks = ctx.freezing?.has(ctx.sourceFile.fileName) === true;
  return typedCall(NATIVE_SEQUENCE_INTRINSIC, [
    { kind: "Assignment", op: "assign", target: held, value: lowerExpression(read.holder, ctx), loc },
    { kind: "Assignment", op: "assign", target: { kind: "MemberAccess", object: { ...held }, property: read.key, computed: false, loc }, value: asks ? frozenWrite({ ...held }, value, loc) : value, loc },
    { ...held },
  ], loc);
}

/** Reading it twice is reading it once: a name, a literal or a field path of them. */
function isRepeatableOperand(node: IRNode): boolean {
  if (node.kind === "MemberAccess") return isRepeatableOperand(node.object) && (typeof node.property === "string" || isRepeatableOperand(node.property));
  return node.kind === "Identifier" || node.kind === "Literal" || node.kind === "StringLiteral";
}

/**
 * Whether `??=` and its kin are written as the read and the assignment: the receiver and the key can be evaluated
 * twice, or `value` awaits, which only that form leaves unevaluated when the read decides so.
 */
function keepsBothSides(object: IRNode, key: string | IRNode, value: ts.Expression): boolean {
  return isRepeatableOperand(object) && (typeof key === "string" || isRepeatableOperand(key)) || containsAwait(value);
}

function containsAwait(node: ts.Node): boolean {
  if (ts.isAwaitExpression(node)) return true;
  return !ts.isFunctionLike(node) && (ts.forEachChild(node, (child) => containsAwait(child) ? true : undefined) ?? false);
}

/** `a ??= b`, `a ||= b`, `a &&= b`: the assignment runs only when the read decides so. */
function lowerLogicalAssignment(node: ts.BinaryExpression, ctx: LoweringContext): IRNode | null {
  const operator = node.operatorToken.kind;
  if (
    operator !== ts.SyntaxKind.QuestionQuestionEqualsToken &&
    operator !== ts.SyntaxKind.BarBarEqualsToken &&
    operator !== ts.SyntaxKind.AmpersandAmpersandEqualsToken
  ) {
    return null;
  }
  const loc = getLoc(node);
  const code = TYPED_ARRAY_UPDATE_OPS[operator]!;
  const left = node.left;
  if (isNamedAccess(left) && propertyAccessor(left, "set", ctx) && propertyAccessor(left, "get", ctx) && isRepeatableReceiver(left.expression)) {
    // Through the accessors: the property itself is not where the value lives.
    const read = (): IRNode => lowerAccessorCall(left, "get", [], ctx);
    const set = lowerAccessorCall(left, "set", [lowerExpression(node.right, ctx)], ctx);
    const write: IRNode = { kind: "Call", callee: { kind: "Identifier", name: NATIVE_SEQUENCE_INTRINSIC, loc }, args: [set, read()], loc };
    return logicalNode(code, read(), write, loc);
  }
  const target = lowerAssignmentTarget(left, ctx);
  if (target.kind === "MemberAccess" && !keepsBothSides(target.object, target.property, node.right)) {
    const key: IRNode = typeof target.property === "string" ? { kind: "StringLiteral", value: target.property, loc } : target.property;
    return {
      kind: "Call",
      callee: { kind: "Identifier", name: NATIVE_LOGICAL_MEMBER_INTRINSIC, loc },
      args: [target.object, key, { kind: "Literal", value: code, loc }, lowerExpression(node.right, ctx)],
      loc,
    };
  }
  const assign: IRNode = { kind: "Assignment", op: "assign", target, value: lowerExpression(node.right, ctx), loc };
  return logicalNode(code, target, assign, loc);
}

/**
 * `fn.call` / `fn.apply` of the Function prototype (not a user method that
 * happens to be called `call`): the property resolves to the lib interfaces.
 */
function functionPrototypeMethod(node: ts.CallExpression, checker: ts.TypeChecker): "call" | "apply" | "bind" | null {
  if (!ts.isPropertyAccessExpression(node.expression)) return null;
  const method = node.expression.name.text;
  if (method !== "call" && method !== "apply" && method !== "bind") return null;
  const declaration = checker.getSymbolAtLocation(node.expression.name)?.declarations?.[0];
  const owner = declaration?.parent;
  if (owner === undefined || !ts.isInterfaceDeclaration(owner)) return null;
  const ownerName = owner.name.text;
  if (ownerName !== "Function" && ownerName !== "CallableFunction" && ownerName !== "NewableFunction") return null;
  return declaration!.getSourceFile().isDeclarationFile ? method : null;
}

/**
 * A call's arguments. A spread argument makes the list a run-time array
 * (`applyArgs`), built in order from the plain and spread arguments.
 */
function lowerCallArguments(
  callee: IRNode,
  args: readonly ts.Expression[],
  ctx: LoweringContext,
  loc: SourceLoc | undefined,
  binding: { thisArg?: IRNode; thisValue?: IRNode; optionalCall?: boolean },
): IRNode {
  const explicitThis = binding.thisValue !== undefined ? [binding.thisValue] : [];
  const spread = args.some((arg) => ts.isSpreadElement(arg));
  return {
    kind: "Call",
    callee,
    args: [...explicitThis, ...(spread ? [lowerSpreadList(args, ctx, loc)] : args.map((arg, index) => index === 0 && isArrayFrom((arg.parent as ts.CallExpression).expression, ctx)
      ? listedValues(arg, lowerExpression(arg, ctx), ctx) : lowerArgument(arg, ctx)))],
    ...(binding.optionalCall ? { optionalCall: true } : {}),
    ...(binding.thisArg !== undefined ? { thisArg: binding.thisArg } : {}),
    ...(explicitThis.length > 0 ? { explicitThis: true } : {}),
    ...(spread ? { spreadArgs: true } : {}),
    loc,
  };
}

/** A `const`, or a parameter or `let` that nothing writes: the same value each time it is read. */
function isUnchangingName(node: ts.Expression, ctx: LoweringContext): node is ts.Identifier {
  if (!ts.isIdentifier(node)) return false;
  const declaration = ctx.checkerByFile?.get(ctx.sourceFile.fileName)?.getSymbolAtLocation(node)?.valueDeclaration;
  return declaration !== undefined && ts.isVariableDeclaration(declaration) && ts.isVariableDeclarationList(declaration.parent) &&
    (declaration.parent.flags & ts.NodeFlags.Const) !== 0;
}

/**
 * `a?.b.c(d)`, a whole chain (ES OptionalExpression): what is before the first `?.` runs once; nullish, the chain gives
 * undefined and nothing after runs; if not, the rest is ordinary accesses and calls on that value, typed and resolved as
 * any other. A second `?.` is a chain in that rest. `f?.()` that ends the chain stays a call that asks (`optionalCall`).
 * Null when nothing in the chain is left to ask.
 */
function lowerOptionalChain(node: ts.OptionalChain, ctx: LoweringContext): IRNode | null {
  let base: ts.Expression | null = null;
  for (let link: ts.Node = node; ts.isOptionalChain(link) && ctx.chainBases?.has(link) !== true; link = link.expression) {
    if (ts.isNonNullExpression(link) || link.questionDotToken === undefined || ctx.chainBases?.has(link.expression) === true) continue;
    if (!ts.isCallExpression(link)) base = link.expression;
    else if (link !== node) base = link;
  }
  if (base === null) return null;
  const loc = getLoc(base), value = lowerExpression(base, ctx);
  let held = value;
  let asked = value;
  if (!isUnchangingName(base, ctx)) {
    const name = `__ntsc_chain_${ctx.state.nextEnvId++}`;
    ctx.lexical.temporaries.push(name);
    held = { kind: "Identifier", name, loc };
    asked = { kind: "Assignment", op: "assign", target: { kind: "Identifier", name, loc }, value, loc };
  }
  const bases = ctx.chainBases ??= new Map<ts.Node, IRNode>();
  bases.set(base, held);
  const rest = lowerExpression(node, ctx);
  bases.delete(base);
  return {
    kind: "Conditional",
    condition: { kind: "Binary", op: "eq", left: asked, right: { kind: "NullLiteral", loc }, loc },
    consequent: { kind: "UndefinedLiteral", loc },
    alternate: rest,
    loc: getLoc(node),
  };
}

/** What `then` lowers reads `value` where `node` is written. */
function replacingNode(node: ts.Node, value: IRNode, then: () => IRNode, ctx: LoweringContext): IRNode {
  const bases = ctx.chainBases ??= new Map<ts.Node, IRNode>();
  bases.set(node, value);
  const made = then();
  bases.delete(node);
  return made;
}

/** The write `node`, asking first whether the object is frozen; null in a program that never freezes. */
function lowerAskingWrite(node: ts.Expression, ctx: LoweringContext): IRNode | null {
  const checker = ctx.freezing?.has(ctx.sourceFile.fileName) === true ? ctx.checkerByFile?.get(ctx.sourceFile.fileName) : undefined;
  if (checker === undefined || node.pos < 0) return null;
  const asking = ctx.asking ??= new Set<ts.Node>();
  if (asking.has(node)) return null;
  asking.add(node);
  const made = lowerFrozenWrite(node, {
    lower: (inner) => lowerExpression(inner, ctx),
    replacing: (inner, value, then) => replacingNode(inner, value, then, ctx),
    temporary: () => {
      const name = `__ntsc_held_${ctx.state.nextEnvId++}`;
      ctx.lexical.temporaries.push(name);
      return name;
    },
    checker,
    isAccessor: (inner, kind) => propertyAccessor(inner, kind, ctx),
    loc: getLoc(node),
  });
  asking.delete(node);
  return made;
}

export function lowerExpression(
  node: ts.Expression,
  ctx: LoweringContext,
): IRNode {
  activeLocSourceFile = ctx.sourceFile;
  // Before what is around it is taken off: the base of `(make())?.x` is what the parentheses are around, run once.
  const base = ctx.chainBases?.get(node);
  if (base !== undefined) return base;
  if (ts.isParenthesizedExpression(node)) {
    return lowerExpression(node.expression, ctx);
  }
  if (ts.isAsExpression(node)) {
    return lowerExpression(node.expression, ctx);
  }
  if (ts.isSatisfiesExpression(node)) {
    return lowerExpression(node.expression, ctx);
  }
  if (ts.isNonNullExpression(node)) {
    return lowerExpression(node.expression, ctx);
  }
  if (ts.isTypeAssertionExpression(node)) {
    return lowerExpression(node.expression, ctx);
  }

  const owner = ctx.ownership?.holds.get(node);
  if (owner !== undefined || (ctx.ownership?.collected === true && ctx.ownership.escapes.has(node))) {
    // An optional chain lowers its own node again, inside of the test for `null`: one of the two takes the value.
    const holding = ctx.holding ??= new Set<ts.Node>();
    if (!holding.has(node)) {
      holding.add(node);
      const made = lowerExpression(node, ctx);
      holding.delete(node);
      return owner === undefined ? keepExpression(made) : holdExpression(owner, made);
    }
  }
  if (ts.isOptionalChain(node)) {
    const chain = lowerOptionalChain(node, ctx);
    if (chain !== null) return chain;
  }

  const asked = lowerAskingWrite(node, ctx);
  if (asked !== null) return asked;

  const typedAccess = lowerTypedArrayElementAccess(node, ctx);
  if (typedAccess !== null) return typedAccess;

  if (ts.isJsxSelfClosingElement(node)) {
    return lowerJsxSelfClosingElement(node, ctx);
  }
  if (ts.isJsxElement(node)) {
    return lowerJsxElement(node, ctx);
  }
  if (ts.isJsxFragment(node)) {
    return lowerJsxFragment(node, ctx);
  }

  if (ts.isClassExpression(node)) {
    return lowerClassLike(node, ctx);
  }

  if (ts.isNumericLiteral(node)) {
    return { kind: "Literal", value: parseFloat(node.text), loc: getLoc(node) };
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return { kind: "StringLiteral", value: node.text, loc: getLoc(node) };
  }
  if (ts.isTemplateExpression(node)) {
    const parts = getTemplateParts(node);
    return {
      kind: "TemplateLiteral",
      quasis: parts.cooked,
      expressions: parts.expressions.map((expr) => lowerExpression(expr, ctx)),
      loc: getLoc(node),
    } satisfies IRTemplateLiteral;
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword) {
    return { kind: "BooleanLiteral", value: true, loc: getLoc(node) };
  }
  if (node.kind === ts.SyntaxKind.FalseKeyword) {
    return { kind: "BooleanLiteral", value: false, loc: getLoc(node) };
  }
  if (node.kind === ts.SyntaxKind.NullKeyword) {
    return { kind: "NullLiteral", loc: getLoc(node) };
  }
  if (node.kind === ts.SyntaxKind.UndefinedKeyword) {
    return { kind: "UndefinedLiteral", loc: getLoc(node) };
  }

  if (ts.isIdentifier(node)) {
    // `Uint8Array`, `ArrayBuffer`, `DataView`... of the standard library are the typed array runtime's classes.
    const typedGlobal = ownEntry(TYPED_ARRAY_GLOBALS, node.text);
    if (typedGlobal && isLibGlobal(node, ctx)) return { kind: "Identifier", name: typedGlobal, loc: getLoc(node) };
    if (node.text === "RegExp" && isLibGlobal(node, ctx)) return { kind: "Identifier", name: "__ntsc_RegExp", loc: getLoc(node) };
    // `EventTarget`, `AbortController`... of ts-native-types: the EventTarget runtime's classes (KNOWN_ISSUES §201).
    const eventGlobal = ownEntry(EVENT_TARGET_GLOBALS, node.text);
    if (eventGlobal && resolveBinding(ctx.lexical, node.text).kind === "free" &&
      isEventTargetGlobal(node, ctx.checkerByFile?.get(ctx.sourceFile.fileName))) return { kind: "Identifier", name: eventGlobal, loc: getLoc(node) };
    // `TextEncoder`, `TextDecoder` of ts-native-types: the encoding runtime's classes.
    const encodingGlobal = ownEntry(TEXT_ENCODING_GLOBALS, node.text);
    if (encodingGlobal && resolveBinding(ctx.lexical, node.text).kind === "free" &&
      isTextEncodingGlobal(node, ctx.checkerByFile?.get(ctx.sourceFile.fileName))) return { kind: "Identifier", name: encodingGlobal, loc: getLoc(node) };
    // `fetch`, `Headers`, `URL`... of ts-native-types: the network runtime's (features/web).
    const webGlobal = ownEntry(WEB_GLOBALS, node.text);
    if (webGlobal && resolveBinding(ctx.lexical, node.text).kind === "free" &&
      isWebGlobal(node, ctx.checkerByFile?.get(ctx.sourceFile.fileName))) return { kind: "Identifier", name: webGlobal.name, loc: getLoc(node) };
    // `Number`, `String`, `parseInt`... of the language read as a value: the runtime function.
    const globalValue = ownEntry(GLOBAL_FUNCTION_VALUES, node.text);
    if (globalValue && isGlobalFunctionValuePosition(node) && isLibGlobal(node, ctx)) return { kind: "Identifier", name: globalValue, loc: getLoc(node) };
    // `TypeError` as a value (`assert.throws(fn, TypeError)`, `[Error, RangeError]`):
    // the error prelude's base class, which carries the built-in's index.
    const builtinError = builtinErrorConstructor(node, ctx);
    if (builtinError !== null) return { kind: "Identifier", name: builtinErrorBaseClass(builtinError), loc: getLoc(node) };
    return bindingReference(renamedText(node, node.text, ctx), ctx, getLoc(node));
  }

  if (ts.isArrowFunction(node)) {
    const id = functionNumber(node, ctx);
    const name = `__anon_arrow_${id}`;
    return lowerFunction(node, name, ctx);
  }

  if (ts.isFunctionExpression(node)) {
    const id = functionNumber(node, ctx);
    const name = `__anon_fn_${id}`;
    // `function f() { ... f ... }`: the name is bound inside the function to
    // the closure itself, in a record of its own between the surrounding
    // scopes and the function (one per evaluation, as in JavaScript).
    if (node.name !== undefined && functionExpressionCallsItself(node, ctx)) {
      const record: IRNode = {
        kind: "ObjectLiteral",
        properties: [
          { key: "0", value: { kind: "UndefinedLiteral" } },
          { key: ENV_OUTER_SLOT, value: innermostRecord(ctx.lexical) },
        ],
      };
      const selfScope: LexicalScope = {
        bindings: new Map<string, string | null>([[node.name.text, "0"]]),
        record,
        owner: ctx.lexical.functionId,
      };
      const selfCtx: LoweringContext = { ...ctx, lexical: { ...ctx.lexical, scopes: [...ctx.lexical.scopes, selfScope] } };
      const closure = lowerFunction(node, name, selfCtx);
      return closure.kind === "Closure" ? { ...closure, selfSlot: true } : closure;
    }
    return lowerFunction(node, name, ctx);
  }

  if (ts.isBinaryExpression(node)) {
    const logicalAssignment = lowerLogicalAssignment(node, ctx);
    if (logicalAssignment !== null) return logicalAssignment;
  }
  if (
    ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "Math" &&
    Object.prototype.hasOwnProperty.call(MATH_CONSTANTS, node.name.text) && isLibGlobal(node.expression, ctx)
  ) {
    return { kind: "Literal", value: MATH_CONSTANTS[node.name.text]!, loc: getLoc(node) };
  }
  if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "Number" && isLibGlobal(node.expression, ctx)) {
    const name = node.name.text;
    if (Object.prototype.hasOwnProperty.call(NUMBER_CONSTANTS, name)) return { kind: "Literal", value: NUMBER_CONSTANTS[name]!, loc: getLoc(node) };
    const global = ownEntry(NUMBER_CONSTANT_GLOBALS, name);
    if (global === "-Infinity") {
      return { kind: "Unary", op: "neg", operand: { kind: "Identifier", name: "Infinity", loc: getLoc(node) }, loc: getLoc(node) };
    }
    if (global !== undefined) return { kind: "Identifier", name: global, loc: getLoc(node) };
  }
  const accessorWrite = lowerAccessorWrite(node, ctx);
  if (accessorWrite !== null) return accessorWrite;
  if (ts.isBinaryExpression(node) && assignMap[node.operatorToken.kind]) {
    const op = assignMap[node.operatorToken.kind]!;
    let left: ts.Expression = node.left;
    while (ts.isNonNullExpression(left) || ts.isParenthesizedExpression(left)) left = left.expression;
    let target: IRIdentifier | IRMemberAccess;
    if (ts.isIdentifier(left)) {
      const resolved = bindingReference(renamedText(left, left.text, ctx), ctx, getLoc(left));
      if (resolved.kind !== "Identifier" && resolved.kind !== "MemberAccess") throw unsupportedLoweringError("expression", left, ctx);
      target = resolved;
    } else if (ts.isPropertyAccessExpression(left)) {
      target = {
        kind: "MemberAccess",
        object: lowerExpression(left.expression, ctx),
        property: memberNameKey(left.name),
        computed: false,
        loc: getLoc(left),
      };
    } else if (ts.isElementAccessExpression(left) && left.argumentExpression) {
      target = {
        kind: "MemberAccess",
        object: lowerExpression(left.expression, ctx),
        property: lowerElementKey(left, ctx),
        computed: true,
        loc: getLoc(left),
      };
    } else {
      throw unsupportedLoweringError("expression", left, ctx);
    }
    return {
      kind: "Assignment",
      op,
      target,
      value: lowerExpression(node.right, ctx),
      loc: getLoc(node),
    };
  }

  if (ts.isBinaryExpression(node)) {
    const opToken = node.operatorToken.kind;
    // `a, b` (the comma operator, a for's `i++, j--`): both in order, the last's value.
    if (opToken === ts.SyntaxKind.CommaToken) {
      return {
        kind: "Call",
        callee: { kind: "Identifier", name: NATIVE_SEQUENCE_INTRINSIC, loc: getLoc(node) },
        args: [lowerExpression(node.left, ctx), lowerExpression(node.right, ctx)],
        loc: getLoc(node),
      };
    }
    if (opToken === ts.SyntaxKind.InstanceOfKeyword) {
      // `x instanceof TypeError` keeps the built-in's name: the emitter tests a
      // native error by its built-in index (the identifier as a value is the
      // prelude's base class, which native errors are not instances of).
      const builtinRight = builtinErrorConstructor(node.right, ctx);
      // `x instanceof String|Number|Boolean`: there are no wrapper objects (`new String` is rejected by the strict
      // check), so a primitive never is one. The operand is still evaluated (its effects are kept), the result is `false`.
      if (ts.isIdentifier(node.right) && PRIMITIVE_WRAPPER_NAMES.has(node.right.text) && isLibGlobal(node.right, ctx)) {
        return {
          kind: "Call",
          callee: { kind: "Identifier", name: NATIVE_SEQUENCE_INTRINSIC, loc: getLoc(node) },
          args: [lowerExpression(node.left, ctx), { kind: "BooleanLiteral", value: false, loc: getLoc(node) }],
          loc: getLoc(node),
        };
      }
      const known = nativeClassTest(node.right, ctx);
      if (known !== null) return typedCall(known, [lowerExpression(node.left, ctx)], getLoc(node));
      return {
        kind: "Binary",
        op: "instanceOf",
        left: lowerExpression(node.left, ctx),
        right: builtinRight !== null ? { kind: "Identifier", name: builtinRight, loc: getLoc(node.right) } : lowerExpression(node.right, ctx),
        loc: getLoc(node),
      };
    }
    if (opToken === ts.SyntaxKind.InKeyword && ts.isPrivateIdentifier(node.left)) {
      const loc = getLoc(node);
      return { kind: "Binary", op: "in", left: { kind: "StringLiteral", value: declaredSlotKey(node.left, ctx), loc }, right: lowerExpression(node.right, ctx), loc };
    }
    if (opToken === ts.SyntaxKind.AsteriskAsteriskToken) {
      const loc = getLoc(node);
      return {
        kind: "Call",
        callee: { kind: "Identifier", name: NATIVE_POW_RUNTIME, loc },
        args: [lowerExpression(node.left, ctx), lowerExpression(node.right, ctx)],
        loc,
      };
    }
    const arith = arithmeticMap[opToken as ts.BinaryOperator];
    const comp = comparisonMap[opToken];
    const bit = bitwiseMap[opToken];
    const log = logicalMap[opToken];

    if (opToken === ts.SyntaxKind.QuestionQuestionToken) {
      return {
        kind: "NullishCoalescing",
        left: lowerExpression(node.left, ctx),
        right: lowerExpression(node.right, ctx),
        loc: getLoc(node),
      };
    }

    const op = arith ?? comp ?? bit ?? log;
    if (op) {
      const left = lowerExpression(node.left, ctx);
      const right = lowerExpression(node.right, ctx);
      // `2 * 3`, `1 << 4`, `-1 + 8`: dois literais numericos sao um literal. Modulo "use raw" (palavra crua,
      // aritmetica com wrap de 64 bits) nunca dobra.
      if (left.kind === "Literal" && right.kind === "Literal" && (arith !== undefined || bit !== undefined) && !sourceFileUsesRawLane(ctx.sourceFile)) {
        const folded = foldNumericBinary(op as ArithmeticOp | BitwiseOp, left.value, right.value);
        if (folded !== null) return { kind: "Literal", value: folded, loc: getLoc(node) };
      }
      return {
        kind: "Binary",
        op,
        left,
        right,
        ...(sourceFileUsesRawLane(ctx.sourceFile) &&
          (op === "lt" || op === "le" || op === "gt" || op === "ge") &&
          rawComparisonIsSigned(node.left, node.right, ctx)
          ? { rawCompareSigned: true }
          : {}),
        loc: getLoc(node),
      };
    }
  }

  if (ts.isDeleteExpression(node)) {
    const targetExpr = node.expression;
    let target: IRIdentifier | IRMemberAccess;
    if (ts.isPropertyAccessExpression(targetExpr)) {
      target = {
        kind: "MemberAccess",
        object: lowerExpression(targetExpr.expression, ctx),
        property: memberNameKey(targetExpr.name),
        computed: false,
        loc: getLoc(targetExpr),
      };
    } else if (
      ts.isElementAccessExpression(targetExpr) &&
      targetExpr.argumentExpression
    ) {
      target = {
        kind: "MemberAccess",
        object: lowerExpression(targetExpr.expression, ctx),
        property: lowerElementKey(targetExpr, ctx),
        computed: true,
        loc: getLoc(targetExpr),
      };
    } else {
      throw unsupportedLoweringError("expression", targetExpr, ctx);
    }
    // With the objects runtime woven (executables), the key really goes away
    // (features/objects/runtime/expando.ts); otherwise it becomes undefined.
    const deleteRuntime = ctx.nativeExports?.get("native:objects")?.get("__ntsc_object_delete");
    if (deleteRuntime && target.kind === "MemberAccess") {
      const key: IRNode = typeof target.property === "string"
        ? { kind: "StringLiteral", value: target.property, loc: getLoc(targetExpr) }
        : target.property;
      const remove: IRIdentifier = { kind: "Identifier", name: deleteRuntime, loc: getLoc(node) };
      const accessorDelete = ctx.nativeExports?.get("native:objects")?.get("__ntsc_object_accessor_delete");
      return {
        kind: "Call",
        callee: accessorDelete === undefined ? remove : { ...remove, name: accessorDelete },
        args: accessorDelete === undefined ? [target.object, key] : [target.object, key, remove],
        loc: getLoc(node),
      };
    }
    return {
      kind: "Assignment",
      op: "assign",
      target,
      value: { kind: "UndefinedLiteral", loc: getLoc(node) },
      loc: getLoc(node),
    };
  }

  if (ts.isPostfixUnaryExpression(node)) {
    const accessorIncDec = lowerAccessorWrite(node, ctx);
    if (accessorIncDec !== null) return accessorIncDec;
    const op = node.operator;
    const operand = node.operand;
    if (
      op === ts.SyntaxKind.PlusPlusToken ||
      op === ts.SyntaxKind.MinusMinusToken
    ) {
      const incDecOp = op === ts.SyntaxKind.PlusPlusToken ? "inc" : "dec";
      let target: IRIdentifier | IRMemberAccess;
      if (ts.isIdentifier(operand)) {
        const binding = lowerExpression(operand, ctx);
        if (binding.kind !== "Identifier" && binding.kind !== "MemberAccess") {
          throw unsupportedLoweringError("expression", operand, ctx);
        }
        target = binding;
      } else if (ts.isPropertyAccessExpression(operand)) {
        target = {
          kind: "MemberAccess",
          object: lowerExpression(operand.expression, ctx),
          property: memberNameKey(operand.name),
          computed: false,
          loc: getLoc(operand),
        };
      } else if (ts.isElementAccessExpression(operand)) {
        const access = lowerExpression(operand, ctx);
        if (access.kind !== "MemberAccess") throw unsupportedLoweringError("expression", operand, ctx);
        target = access;
      } else {
        throw unsupportedLoweringError("expression", operand, ctx);
      }
      return { kind: "PostfixIncDec", op: incDecOp, target, loc: getLoc(node) };
    }
  }

  if (ts.isPrefixUnaryExpression(node)) {
    const accessorIncDec = lowerAccessorWrite(node, ctx);
    if (accessorIncDec !== null) return accessorIncDec;
    const op = node.operator;
    if (
      op === ts.SyntaxKind.PlusPlusToken ||
      op === ts.SyntaxKind.MinusMinusToken
    ) {
      const operand = node.operand;
      const incDecOp = op === ts.SyntaxKind.PlusPlusToken ? "inc" : "dec";
      let target: IRIdentifier | IRMemberAccess;
      if (ts.isIdentifier(operand)) {
        const binding = lowerExpression(operand, ctx);
        if (binding.kind !== "Identifier" && binding.kind !== "MemberAccess") {
          throw unsupportedLoweringError("expression", operand, ctx);
        }
        target = binding;
      } else if (ts.isPropertyAccessExpression(operand)) {
        target = {
          kind: "MemberAccess",
          object: lowerExpression(operand.expression, ctx),
          property: memberNameKey(operand.name),
          computed: false,
          loc: getLoc(operand),
        };
      } else if (ts.isElementAccessExpression(operand)) {
        const access = lowerExpression(operand, ctx);
        if (access.kind !== "MemberAccess") throw unsupportedLoweringError("expression", operand, ctx);
        target = access;
      } else {
        throw unsupportedLoweringError("expression", operand, ctx);
      }
      return { kind: "PrefixIncDec", op: incDecOp, target, loc: getLoc(node) };
    }
  }

  // `void expr`: the operand runs, the value is undefined.
  if (ts.isVoidExpression(node)) {
    const loc = getLoc(node);
    return {
      kind: "Call",
      callee: { kind: "Identifier", name: NATIVE_SEQUENCE_INTRINSIC, loc },
      args: [lowerExpression(node.expression, ctx), { kind: "UndefinedLiteral", loc }],
      loc,
    };
  }

  if (ts.isTypeOfExpression(node)) {
    return {
      kind: "Unary",
      op: "typeof",
      operand: lowerExpression(node.expression, ctx),
      loc: getLoc(node),
    } satisfies IRUnary;
  }

  if (ts.isPrefixUnaryExpression(node)) {
    const op =
      node.operator === ts.SyntaxKind.ExclamationToken
        ? "not"
        : node.operator === ts.SyntaxKind.TildeToken
          ? "bnot"
          : node.operator === ts.SyntaxKind.MinusToken
            ? "neg"
            : node.operator === ts.SyntaxKind.PlusToken
              ? "pos"
              : null;
    // `+x` / `-x` of a value that may not be a number run ToNumber first
    // (StringToNumber for a string: `+"8"` is 8), as Number(x) does.
    if ((op === "pos" || op === "neg") && !expressionIsNumber(node.operand, ctx) && isToNumberOperand(node.operand, ctx)) {
      const loc = getLoc(node);
      const converted: IRNode = {
        kind: "Call",
        callee: { kind: "Identifier", name: "__ntsc_to_number", loc },
        args: [lowerExpression(node.operand, ctx)],
        loc,
      };
      return op === "pos" ? converted : { kind: "Unary", op: "neg", operand: converted, loc } satisfies IRUnary;
    }
    if (op) {
      const operand = lowerExpression(node.operand, ctx);
      // `-1`, `-0.5`, `+3`: unario sobre literal numerico e o proprio literal (ECMAScript: -x e a
      // negacao IEEE; `-0` fica -0, que o emissor ja boxa como float). Sem isto cada `-1` virava
      // comparacao com zero + subtracao + chamada de `ntsc_number_neg_runtime` no caminho lento.
      if ((op === "neg" || op === "pos") && operand.kind === "Literal") {
        return { kind: "Literal", value: op === "neg" ? -operand.value : operand.value, loc: getLoc(node) };
      }
      if (op === "bnot" && operand.kind === "Literal" && !sourceFileUsesRawLane(ctx.sourceFile)) {
        return { kind: "Literal", value: ~operand.value, loc: getLoc(node) };
      }
      if (op === "not" && operand.kind === "Literal") {
        return { kind: "BooleanLiteral", value: !operand.value, loc: getLoc(node) };
      }
      return {
        kind: "Unary",
        op,
        operand,
        loc: getLoc(node),
      } satisfies IRUnary;
    }
  }

  if (ts.isConditionalExpression(node)) {
    return {
      kind: "Conditional",
      condition: lowerExpression(node.condition, ctx),
      consequent: lowerExpression(node.whenTrue, ctx),
      alternate: lowerExpression(node.whenFalse, ctx),
      loc: getLoc(node),
    } satisfies IRConditional;
  }

  if (isNamedAccess(node) && propertyAccessor(node, "get", ctx)) {
    return lowerAccessorCall(node, "get", [], ctx);
  }
  if (ts.isPropertyAccessExpression(node)) {
    const member = enumMemberValue(node, ctx.checkerByFile?.get(ctx.sourceFile.fileName));
    if (member !== undefined) return typeof member === "number" ? { kind: "Literal", value: member, loc: getLoc(node) } : { kind: "StringLiteral", value: member, loc: getLoc(node) };
    const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName), known = checker === undefined ? null : functionProperty(node.expression, node.name.text, checker);
    if (known !== null) return typeof known === "number" ? { kind: "Literal", value: known, loc: getLoc(node) } : { kind: "StringLiteral", value: known, loc: getLoc(node) };
    if (checker !== undefined && isObjectPrototypeValue(node, checker)) return typedCall("__ntsc_object_prototype", [], getLoc(node));
    // `C.prototype` of a class is its `__methods` table, which every `new C()`
    // copies: `C.prototype.m = f` replaces `m` for the instances made after it
    // (KNOWN_ISSUES §118).
    if (node.name.text === "prototype" && isClassReference(node.expression, ctx)) {
      return { kind: "MemberAccess", object: lowerExpression(node.expression, ctx), property: "__methods", computed: false, loc: getLoc(node) };
    }
    // `x.constructor` (the language's, not a declared property): the error
    // prelude's helper (an own key, a class instance's class, a native error's
    // built-in class; KNOWN_ISSUES §119).
    if (readsLibConstructor(node, ctx.checkerByFile?.get(ctx.sourceFile.fileName))) {
      const loc = getLoc(node);
      return { kind: "Call", callee: { kind: "Identifier", name: CONSTRUCTOR_OF_FUNCTION, loc }, args: [lowerExpression(node.expression, ctx)], loc };
    }
    const obj = lowerExpression(node.expression, ctx);
    const reader = checker === undefined || node.pos < 0 ? null : matchReaderAt(node, checker);
    if (reader !== null) return typedCall(reader, [obj], getLoc(node));
    const intl = lowerIntl(node, ctx);
    if (intl !== null) return intl;
    const prop = memberNameKey(node.name);
    return {
      kind: "MemberAccess",
      object: obj,
      property: prop,
      computed: false,
      ...(isExactlyNumberRead(node, ctx) ? { numberField: true as const } : {}),
      loc: getLoc(node),
    } satisfies IRMemberAccess;
  }

  if (ts.isElementAccessExpression(node)) {
    const obj = lowerExpression(node.expression, ctx);
    const arg = node.argumentExpression;
    const walked = symbolKey(arg);
    if (walked !== null) return { kind: "MemberAccess", object: obj, property: walked, computed: false, loc: getLoc(node) } satisfies IRMemberAccess;
    const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
    const reader = checker !== undefined && node.pos >= 0 ? matchReaderAt(node, checker) : null;
    if (reader !== null) return typedCall(reader, [obj], getLoc(node));
    const prop = arg ? lowerElementKey(node, ctx) : { kind: "Literal" as const, value: 0 };
    return {
      kind: "MemberAccess",
      object: obj,
      property: prop,
      computed: true,
      ...(isNumberArrayElementRead(node, ctx) ? { numberElement: true as const } : {}),
      loc: getLoc(node),
    } satisfies IRMemberAccess;
  }

  if (ts.isObjectLiteralExpression(node)) {
    const lowerProperties = (list: readonly ts.ObjectLiteralElementLike[]): Array<{ key: string; value: IRNode }> => {
      const properties: Array<{ key: string; value: IRNode }> = [];
      for (const prop of list) {
        // `__proto__: null` sets the prototype, it is not an own property; with
        // no prototype chain, a null-prototype object is just an object.
        if (
          ts.isPropertyAssignment(prop) &&
          (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) &&
          prop.name.text === "__proto__" &&
          prop.initializer.kind === ts.SyntaxKind.NullKeyword
        ) {
          continue;
        }
        if (ts.isPropertyAssignment(prop)) {
          const key = memberKey(prop, ctx);
          properties.push({
            key,
            value: lowerExpression(prop.initializer, ctx),
          });
        } else if (ts.isShorthandPropertyAssignment(prop)) {
          const name = prop.name.getText(ctx.sourceFile);
          properties.push({
            key: name,
            value: lowerExpression(prop.name, ctx),
          });
        } else if (ts.isMethodDeclaration(prop)) {
          const key = memberKey(prop, ctx);
          const id = functionNumber(prop, ctx);
          // A chave vira NOME DE SIMBOLO no .s; chave com hifen/barra/espaco
          // emitiria assembly invalido (`__method_my-method_2:`). O id ja e
          // unico, entao o slug so precisa ser legivel, nao reversivel.
          const slug = key.replace(/[^A-Za-z0-9_]/g, "_");
          const fnName = `__method_${slug}_${id}`;
          properties.push({
            key,
            value: lowerFunction(prop, fnName, ctx),
          });
        } else if (ts.isAccessor(prop)) {
          // The two of a name go together, where the first one is written (`features/objects/runtime/accessors.ts`).
          const pair = list.filter(ts.isAccessor).filter((one) => memberKey(one, ctx) === memberKey(prop, ctx));
          if (pair[0] !== prop) continue;
          for (const kind of [ts.SyntaxKind.GetAccessor, ts.SyntaxKind.SetAccessor]) {
            const written = pair.find((one) => one.kind === kind);
            const key = (kind === ts.SyntaxKind.GetAccessor ? "__ntsc_get_" : "__ntsc_set_") + memberKey(prop, ctx);
            const value: IRNode = written === undefined
              ? { kind: "UndefinedLiteral", loc: getLoc(prop) }
              : lowerFunction(written, `__accessor_${key.replace(/[^A-Za-z0-9_]/g, "_")}_${functionNumber(written, ctx)}`, ctx);
            properties.push({ key, value });
          }
        } else {
          throw unsupportedLoweringError("expression", prop, ctx);
        }
      }
      return properties;
    };
    // `{ a, ...x, b }`: the properties before the first spread make the new object, with the literal's type; then each
    // spread is copied into it (`__ntsc_object_spread`) and each later property is put in it (`__ntsc_object_put`), in
    // order. Each call gives the object back, so the next one takes it as its first argument: values are evaluated left
    // to right and nothing else is allocated. When the literal's type is a type parameter there is nothing to lay the new object out by:
    // what is spread first is copied whole (`__ntsc_object_spread_open`).
    const firstSpread = node.properties.findIndex((prop) => ts.isSpreadAssignment(prop));
    if (firstSpread >= 0) {
      const loc = getLoc(node);
      const call = (name: string, args: IRNode[]): IRNode => ({ kind: "Call", callee: { kind: "Identifier", name, loc }, args, loc });
      const first = node.properties[firstSpread]!, checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
      const open = firstSpread === 0 && ts.isSpreadAssignment(first) && checker !== undefined && isOpenType(checker.getTypeAtLocation(node), checker);
      let made: IRNode = open ? call("__ntsc_object_spread_open", [lowerExpression(first.expression, ctx)])
        : { kind: "ObjectLiteral", properties: lowerProperties(node.properties.slice(0, firstSpread)), loc };
      for (const prop of node.properties.slice(open ? 1 : firstSpread)) {
        if (ts.isSpreadAssignment(prop)) made = call("__ntsc_object_spread", [made, lowerExpression(prop.expression, ctx)]);
        else for (const { key, value } of lowerProperties([prop])) made = call("__ntsc_object_put", [made, { kind: "StringLiteral", value: key, loc }, value]);
      }
      return made;
    }
    const properties = lowerProperties(node.properties);
    return { kind: "ObjectLiteral", properties, loc: getLoc(node) };
  }

  if (ts.isArrayLiteralExpression(node)) {
    if (node.elements.some((el) => ts.isSpreadElement(el))) {
      return lowerSpreadList(node.elements, ctx, getLoc(node));
    }
    const elements: IRNode[] = [];
    for (const el of node.elements) {
      elements.push(lowerExpression(el as ts.Expression, ctx));
    }
    return { kind: "ArrayLiteral", elements, loc: getLoc(node) };
  }

  if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
    const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName), made = checker ? arrayMade(node, checker) : null;
    if (made?.kind === "list") return { kind: "ArrayLiteral", elements: made.elements.map((element) => lowerExpression(element, ctx)), loc: getLoc(node) };
    if (made?.kind === "filled") return typedCall(NATIVE_ARRAY_FILLED, [lowerExpression(made.length, ctx), lowerExpression(made.value, ctx)], getLoc(node));
  }
  if (ts.isCallExpression(node)) {
    const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName), foreignText = checker ? foreignTextNeeded(node, checker) : null;
    const made = lowerCall(node, ctx);
    return foreignText === null ? made : { kind: "NullishCoalescing", left: made, right: noForeignText(foreignText, node, ctx) };
  }

  if (ts.isYieldExpression(node)) {
    const { expression } = node, delegate = node.asteriskToken !== undefined && expression !== undefined;
    const value: IRNode = expression === undefined ? { kind: "UndefinedLiteral" } : lowerExpression(expression, ctx);
    return {
      kind: "AwaitExpression",
      operand: delegate && walkOf(expression, ctx) === "none" ? collectionValues(expression, value, ctx) : value,
      yields: delegate ? "delegate" : "value",
      loc: getLoc(node),
    };
  }

  if (ts.isAwaitExpression(node)) {
    return {
      kind: "AwaitExpression",
      operand: lowerExpression(node.expression, ctx),
      loc: getLoc(node),
    };
  }


  if (ts.isTaggedTemplateExpression(node)) {
    const parts = getTemplateParts(node.template);
    if (isRawTemplate(node, ctx.checkerByFile?.get(ctx.sourceFile.fileName))) {
      if (parts.expressions.length === 0) return { kind: "StringLiteral", value: parts.raw[0]!, loc: getLoc(node) };
      return { kind: "TemplateLiteral", quasis: parts.raw, expressions: parts.expressions.map((expr) => lowerExpression(expr, ctx)), loc: getLoc(node) };
    }
    return {
      kind: "TaggedTemplate",
      tag: lowerExpression(node.tag, ctx),
      quasis: parts.cooked,
      raw: parts.raw,
      expressions: parts.expressions.map((expr) => lowerExpression(expr, ctx)),
      loc: getLoc(node),
    } satisfies IRTaggedTemplate;
  }

  // `/source/flags`: a new RegExp of the regexp runtime each time it is evaluated.
  if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) {
    const text = node.getText(ctx.sourceFile);
    const slash = text.lastIndexOf("/");
    const loc = getLoc(node);
    return {
      kind: "Call",
      callee: { kind: "Identifier", name: "__ntsc_RegExp", loc },
      args: [
        { kind: "StringLiteral", value: regexpLiteralSource(text.slice(1, slash)), loc },
        { kind: "StringLiteral", value: text.slice(slash + 1), loc },
      ],
      isNew: true,
      loc,
    } satisfies IRCall;
  }
  if (ts.isNewExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const intl = lowerIntl(node, ctx);
    if (intl !== null) return intl;
    // `new http.Agent(...)`: a class exported by a native module, through its
    // default or namespace import, is constructed by its runtime name.
    const runtimeClass = nativeModuleMemberRuntimeName(node.expression, ctx);
    if (runtimeClass !== null) {
      return {
        kind: "Call",
        callee: { kind: "Identifier", name: runtimeClass, loc: getLoc(node.expression) },
        args: (node.arguments ?? []).map((a) => lowerExpression(a as ts.Expression, ctx)),
        isNew: true,
        loc: getLoc(node),
      } satisfies IRCall;
    }
    // `new ns.Foo(...)` (a namespace import, an object holding a class): the
    // emitter builds it statically when it sees the class, else at run time.
    return {
      kind: "Call",
      callee: lowerExpression(node.expression, ctx),
      ...lowerNewArguments(node, ctx),
      isNew: true,
      ...(newTargetIsClassName(node.expression, ctx) ? {} : { dynamicTarget: true }),
      loc: getLoc(node),
    } satisfies IRCall;
  }
  if (ts.isNewExpression(node) && ts.isIdentifier(node.expression)) {
    const builtinError = builtinErrorConstructor(node.expression, ctx);
    if (builtinError !== null) return lowerBuiltinError(builtinError, node.arguments ?? [], ctx, getLoc(node));
    if (node.expression.text === "Promise" && isLibGlobal(node.expression, ctx)) {
      return promiseCall(PROMISE_NEW_CALL, (node.arguments ?? []).map((argument) => lowerExpression(argument, ctx)), getLoc(node));
    }
    // `new Set(s)` over a string takes its code points.
    const setSource = isBuiltinSetConstructor(ctx.checkerByFile?.get(ctx.sourceFile.fileName), node.expression);
    return {
      kind: "Call",
      callee: lowerClassName(node.expression, ctx),
      ...lowerNewArguments(node, ctx, setSource),
      isNew: true,
      ...(newTargetIsClassName(node.expression, ctx) || localClassNamed(node.expression, ctx) !== null ? {} : { dynamicTarget: true }),
      loc: getLoc(node),
    } satisfies IRCall;
    }
  if (ts.isNewExpression(node)) {
    // `new options["X"]!(...)`, `new (pick())(...)`: any other callee, built at run time.
    return {
      kind: "Call",
      callee: lowerExpression(node.expression, ctx),
      ...lowerNewArguments(node, ctx),
      isNew: true,
      dynamicTarget: true,
      loc: getLoc(node),
    } satisfies IRCall;
  }


  if (node.kind === ts.SyntaxKind.ThisKeyword) {
    const owner = thisBindingOwner(node);
    if (owner !== undefined && isCallThisOwner(owner)) {
      const name = ctx.currentThisName;
      if (!name) throw unsupportedLoweringError("expression", node, ctx);
      return bindingReference(name, ctx, getLoc(node));
    }
    // A module is strict: its top-level `this` is undefined.
    if (owner !== undefined && ts.isSourceFile(owner)) return { kind: "UndefinedLiteral", loc: getLoc(node) };
    if (!ctx.currentClassThisName) {
      throw unsupportedLoweringError("expression", node, ctx);
    }
    return lowerClassBinding(CLASS_THIS_BINDING, "this", node, ctx);
  }
  if (node.kind === ts.SyntaxKind.SuperKeyword) {
    if (!ctx.currentClassSuperName) {
      throw unsupportedLoweringError("expression", node, ctx);
    }
    return lowerClassBinding(CLASS_SUPER_BINDING, "super", node, ctx);
  }
  throw unsupportedLoweringError("expression", node, ctx);
  }

function lowerCall(node: ts.CallExpression, ctx: LoweringContext): IRNode {
  const calledError = builtinErrorConstructor(node.expression, ctx);
  if (calledError !== null) return lowerBuiltinError(calledError, node.arguments, ctx, getLoc(node));
  const globalCall = lowerGlobalCall(node, ctx);
  if (globalCall !== null) return globalCall;
  // An abi.c export is an external entry point. A TS call would prepend a TS
  // env and pass Values to its raw C registers. Follow the resolved signature
  // so imported aliases and function-valued aliases cannot bypass this boundary.
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  const target = checker?.getResolvedSignature(node)?.declaration;
  if (target && ts.isFunctionDeclaration(target) && ctx.nativeAbiCFunctionKeys?.has(nativeAbiFunctionKey(target))) {
    throw new Error(
      `[lower] abi.c '${target.name?.text ?? "<anonymous>"}' exige chamada pela ABI C via foreign.indirect em ${getErrorLoc(node, ctx)}`,
    );
  }
  const functionMethod = checker ? functionPrototypeMethod(node, checker) : null;
  if (functionMethod !== null && ts.isPropertyAccessExpression(node.expression)) {
    // `fn.call(t, a, b)` / `fn.apply(t, list)`: a call of `fn` with `this` = t.
    const [thisNode, ...rest] = node.arguments;
    const thisValue: IRNode = thisNode !== undefined
      ? lowerExpression(thisNode, ctx)
      : { kind: "UndefinedLiteral", loc: getLoc(node) };
    const callee = lowerExpression(node.expression.expression, ctx);
    if (functionMethod === "call") {
      return lowerCallArguments(callee, rest, ctx, getLoc(node), { thisValue });
    }
    if (functionMethod === "bind") {
      // `fn.bind(t, a, b)`: a function that calls fn with this = t and a, b
      // before its own arguments (globals runtime, KNOWN_ISSUES §120).
      const loc = getLoc(node);
      const bound: IRNode = rest.some((argument) => ts.isSpreadElement(argument))
        ? lowerSpreadList(rest, ctx, loc)
        : { kind: "ArrayLiteral", elements: rest.map((argument) => lowerExpression(argument, ctx)), loc };
      return { kind: "Call", callee: { kind: "Identifier", name: "__ntsc_function_bind", loc }, args: [callee, thisValue, bound], loc };
    }
    const list = rest[0];
    return {
      kind: "Call",
      callee,
      args: [thisValue, list !== undefined ? lowerExpression(list, ctx) : { kind: "ArrayLiteral", elements: [] }],
      explicitThis: true,
      spreadArgs: true,
      loc: getLoc(node),
    };
  }
  let thisArg: IRNode | undefined = undefined;
  if (ts.isPropertyAccessExpression(node.expression)) {
    thisArg = lowerExpression(node.expression.expression, ctx);
  } else if (ts.isElementAccessExpression(node.expression)) {
    thisArg = lowerExpression(node.expression.expression, ctx);
  }
  return lowerCallArguments(lowerExpression(node.expression, ctx), node.arguments, ctx, getLoc(node), { thisArg, optionalCall: node.questionDotToken !== undefined });
}

/** What takes the place of the text that a C function did not give: a function, one for each name, that throws. */
function noForeignText(name: string, node: ts.CallExpression, ctx: LoweringContext): IRNode {
  const made = ctx.state.noForeignText ??= new Map<string, string>(), loc = getLoc(node);
  let functionName = made.get(name);
  if (functionName === undefined) {
    functionName = `__ntsc_no_foreign_text_${ctx.state.nextEnvId++}`;
    made.set(name, functionName);
    const message = `${name}: C gave no text (NULL); declare the result as \`utf8 | null\` and look for null`;
    ctx.hoistedFunctions.push({ kind: "function", name: functionName, params: [], paramTypes: [], body: [{ kind: "throw", expression: { kind: "NewError", name: "TypeError", message, loc } }], loc });
  }
  return { kind: "Call", callee: { kind: "Closure", functionName, environment: getClosureEnvNode(ctx), loc }, args: [], loc };
}

function lowerJsxTagName(
  tagName: ts.JsxTagNameExpression,
  ctx: LoweringContext,
): IRNode {
  if (ts.isIdentifier(tagName) && /^[a-z]/.test(tagName.text)) {
    return { kind: "StringLiteral", value: tagName.text, loc: getLoc(tagName) };
  }
  if (ts.isIdentifier(tagName) || ts.isPropertyAccessExpression(tagName)) {
    return lowerExpression(tagName, ctx);
  }
  throw unsupportedLoweringError("expression", tagName, ctx);
}

function lowerJsxReactiveExpression(
  expression: ts.Expression,
  ctx: LoweringContext,
): IRCall {
  const functionName = `__jsx_reactive_${functionNumber(expression, ctx)}`;
  // An arrow in all but the source: `collectCapturedVars` counts it as one, so it reaches the records around it as any other closure.
  const environment = innermostRecord(ctx.lexical);
  const bodyCtx: LoweringContext = { ...ctx, lexical: enterFunction(ctx.lexical, nextFunctionId(ctx), false) };
  const value = lowerExpression(expression, bodyCtx);
  ctx.hoistedFunctions.push({
    kind: "function",
    name: functionName,
    params: [],
    paramTypes: [],
    body: [
      ...takeTemporaries(bodyCtx.lexical),
      {
        kind: "return",
        value,
        loc: getLoc(expression),
      },
    ],
    loc: getLoc(expression),
  });
  return {
    kind: "Call",
    callee: { kind: "Identifier", name: JSX_RUNTIME_REACTIVE_NAME, loc: getLoc(expression) },
    args: [
      {
        kind: "Closure",
        functionName,
        environment,
        loc: getLoc(expression),
      },
    ],
    loc: getLoc(expression),
  };
}

function shouldLowerJsxExpressionAsReactive(expression: ts.Expression): boolean {
  return jsxExpressionContainsReactiveGetCall(expression);
}

function lowerJsxAttributeValue(
  initializer: ts.JsxAttributeValue | undefined,
  ctx: LoweringContext,
  options: { reactive?: boolean } = {},
): IRNode {
  if (!initializer) {
    return { kind: "BooleanLiteral", value: true };
  }
  if (ts.isStringLiteral(initializer)) {
    return { kind: "StringLiteral", value: initializer.text, loc: getLoc(initializer) };
  }
  if (ts.isJsxExpression(initializer)) {
    if (!initializer.expression) {
      return { kind: "UndefinedLiteral", loc: getLoc(initializer) };
    }
    if (options.reactive === true && shouldLowerJsxExpressionAsReactive(initializer.expression)) {
      return lowerJsxReactiveExpression(initializer.expression, ctx);
    }
    return lowerExpression(initializer.expression, ctx);
  }
  throw unsupportedLoweringError("expression", initializer, ctx);
}

function normalizeJsxText(text: string): string {
  // JSX text whitespace handling (React/Babel-compatible). Interior whitespace runs
  // collapse to a single space (mirroring CSS `white-space: normal`); whitespace that
  // only exists because of line breaks / indentation is removed; and an inline space
  // between this text and an adjacent expression/element on the SAME line is preserved.
  // A bare `.trim()` here used to drop those inline boundary spaces (e.g.
  // `Selected: {x} / taps: 0` rendered as `Selected:.../ taps: 0`).
  const lines = text.split(/\r\n|\n|\r/);
  const singleLine = lines.length === 1;
  let lastContentLine = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/\S/.test(lines[i]!)) lastContentLine = i;
  }
  let out = "";
  for (let i = 0; i < lines.length; i++) {
    const isFirstLine = i === 0;
    const isLastLine = i === lines.length - 1;
    let line = lines[i]!.replace(/\s+/g, " ");
    if (!isFirstLine) line = line.replace(/^ /, "");
    if (!isLastLine) line = line.replace(/ $/, "");
    if (line.length === 0) continue;
    if (/\S/.test(line)) {
      if (i !== lastContentLine) line += " ";
      out += line;
    } else if (singleLine) {
      out += " ";
    }
  }
  return out;
}

function lowerJsxChild(
  child: ts.JsxChild,
  ctx: LoweringContext,
  reactiveTextExpressions: boolean,
): IRNode | null {
  if (ts.isJsxText(child)) {
    const text = normalizeJsxText(child.text);
    if (text.length === 0) return null;
    return { kind: "StringLiteral", value: text, loc: getLoc(child) };
  }
  if (ts.isJsxExpression(child)) {
    if (!child.expression) return null;
    return reactiveTextExpressions && shouldLowerJsxExpressionAsReactive(child.expression)
      ? lowerJsxReactiveExpression(child.expression, ctx)
      : lowerExpression(child.expression, ctx);
  }
  if (ts.isJsxElement(child)) return lowerJsxElement(child, ctx);
  if (ts.isJsxSelfClosingElement(child)) return lowerJsxSelfClosingElement(child, ctx);
  if (ts.isJsxFragment(child)) return lowerJsxFragment(child, ctx);
  throw unsupportedLoweringError("expression", child, ctx);
}

function lowerJsxChildren(
  children: readonly ts.JsxChild[],
  ctx: LoweringContext,
  options: { reactiveTextExpressions?: boolean } = {},
): IRNode[] {
  const out: IRNode[] = [];
  const reactiveTextExpressions = options.reactiveTextExpressions !== false;
  for (const child of children) {
    const lowered = lowerJsxChild(child, ctx, reactiveTextExpressions);
    if (lowered) out.push(lowered);
  }
  return out;
}

// The attributes that are written, in their order, and what is inside: nothing is written for one that is not there.
// `{...props}` is copied in its place, as in an object (`{ a, ...x, b }`): the last one of a name is the one that counts.
function lowerJsxProps(
  attrs: ts.JsxAttributes,
  children: readonly IRNode[],
  ctx: LoweringContext,
  reactive: (name: string) => boolean,
): { properties: Array<{ key: string; value: IRNode }>; later: JsxLaterProps[]; keyArg: IRNode | undefined } {
  const properties: Array<{ key: string; value: IRNode }> = [], later: JsxLaterProps[] = [];
  let keyArg: IRNode | undefined;
  const add = (one: { key: string; value: IRNode }): void => { if (later.length === 0) properties.push(one); else later.push(one); };
  for (const attr of attrs.properties) {
    if (ts.isJsxSpreadAttribute(attr)) {
      later.push({ spread: lowerExpression(attr.expression, ctx) });
      continue;
    }
    const name = attr.name.text;
    const value = lowerJsxAttributeValue(attr.initializer, ctx, { reactive: reactive(name) });
    if (name === "key") keyArg = value;
    else add({ key: name, value });
  }
  for (const inside of jsxChildrenProperty(children)) add(inside);
  return { properties, later, keyArg };
}
type JsxLaterProps = { key: string; value: IRNode } | { spread: IRNode };
function withLaterProps(first: IRNode, later: readonly JsxLaterProps[], loc: { line: number; column: number } | undefined): IRNode {
  const call = (name: string, args: IRNode[]): IRNode => ({ kind: "Call", callee: { kind: "Identifier", name, loc }, args, loc });
  let made = first;
  for (const one of later) made = "spread" in one ? call("__ntsc_object_spread", [made, one.spread]) : call("__ntsc_object_put", [made, { kind: "StringLiteral", value: one.key, loc }, one.value]);
  return made;
}

function jsxChildrenProperty(children: readonly IRNode[]): Array<{ key: string; value: IRNode }> {
  if (children.length === 0) return [];
  return [{ key: "children", value: children.length === 1 ? children[0]! : { kind: "ArrayLiteral", elements: [...children] } }];
}

function lowerJsxComponentCall(
  tagName: ts.JsxTagNameExpression,
  attrs: ts.JsxAttributes,
  children: readonly IRNode[],
  ctx: LoweringContext,
  loc: { line: number; column: number } | undefined,
): IRCall {
  const componentExpr = lowerExpression(tagName, ctx);
  const { properties, later, keyArg } = lowerJsxProps(attrs, children, ctx, () => false);
  const props = withLaterProps({ kind: "ObjectLiteral", properties, jsxComponentProps: true, loc: getLoc(attrs) }, later, getLoc(attrs));
  if (componentCallOf(ctx.sourceFile) === undefined) return { kind: "Call", callee: componentExpr, args: [props], loc };
  const args: IRNode[] = keyArg === undefined ? [componentExpr, props] : [componentExpr, props, keyArg];
  return { kind: "Call", callee: { kind: "Identifier", name: JSX_RUNTIME_COMPONENT_NAME, loc }, args, loc };
}

// `jsx(type, props, key)`, each of the last two only where there is one.
function lowerJsxRuntimeCall(
  typeExpr: IRNode,
  properties: Array<{ key: string; value: IRNode }>,
  keyArg: IRNode | undefined,
  loc: { line: number; column: number } | undefined,
  later: readonly JsxLaterProps[] = [],
): IRCall {
  const args: IRNode[] = [typeExpr];
  const first = later[0];
  // What is spread first is copied whole: an element has no type to lay its attributes out by.
  if (properties.length === 0 && first !== undefined && "spread" in first) {
    args.push(withLaterProps({ kind: "Call", callee: { kind: "Identifier", name: "__ntsc_object_spread_open", loc }, args: [first.spread], loc }, later.slice(1), loc));
  } else if (properties.length > 0) args.push(withLaterProps({ kind: "ObjectLiteral", properties, loc }, later, loc));
  else if (keyArg !== undefined) args.push({ kind: "UndefinedLiteral", loc });
  if (keyArg !== undefined) args.push(keyArg);
  return { kind: "Call", callee: { kind: "Identifier", name: JSX_RUNTIME_JSX_NAME, loc }, args, loc };
}

function lowerJsxTag(
  tagName: ts.JsxTagNameExpression,
  attrs: ts.JsxAttributes,
  children: readonly IRNode[],
  ctx: LoweringContext,
  loc: { line: number; column: number } | undefined,
): IRCall {
  if (isComponentTagName(tagName)) return lowerJsxComponentCall(tagName, attrs, children, ctx, loc);
  const { properties, later, keyArg } = lowerJsxProps(attrs, children, ctx, (name) => name === "value");
  return lowerJsxRuntimeCall(lowerJsxTagName(tagName, ctx), properties, keyArg, loc, later);
}

function lowerJsxSelfClosingElement(
  node: ts.JsxSelfClosingElement,
  ctx: LoweringContext,
): IRCall {
  return lowerJsxTag(node.tagName, node.attributes, [], ctx, getLoc(node));
}

function lowerJsxElement(
  node: ts.JsxElement,
  ctx: LoweringContext,
): IRCall {
  const { tagName, attributes } = node.openingElement;
  const children = lowerJsxChildren(node.children, ctx, {
    reactiveTextExpressions: !isComponentTagName(tagName) || forwardsReactiveChildren(ctx.sourceFile, tagName),
  });
  return lowerJsxTag(tagName, attributes, children, ctx, getLoc(node));
}

function lowerJsxFragment(
  node: ts.JsxFragment,
  ctx: LoweringContext,
): IRCall {
  const properties = jsxChildrenProperty(lowerJsxChildren(node.children, ctx));
  return lowerJsxRuntimeCall({ kind: "Identifier", name: JSX_RUNTIME_FRAGMENT_NAME, loc: getLoc(node) }, properties, undefined, getLoc(node));
}


/** Lower a single statement or block. */
function containsFunctionLike(node: ts.Node): boolean {
  let found = false;
  const visit = (child: ts.Node): void => {
    if (found) return;
    if (ts.isFunctionLike(child) || ts.isClassLike(child)) {
      found = true;
      return;
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

/**
 * `for (init; cond; update) body`. A captured `let`/`const` of the header lives
 * in a record copied at the end of each iteration, before the update: every
 * iteration's closures keep their own binding (CreatePerIterationEnvironment).
 */
function lowerForStatement(node: ts.ForStatement, ctx: LoweringContext): TopLevelStmt {
  const initializer = node.initializer;
  const headerDeclarations: ScopedDeclaration[] = [];
  if (initializer && ts.isVariableDeclarationList(initializer) && isBlockScopedList(initializer)) {
    for (const declaration of initializer.declarations) headerDeclarations.push(...patternDeclarations(declaration.name, ctx));
  }
  const headerBindings = scopeBindings(headerDeclarations, ctx);
  const header = enterScope(ctx.lexical, headerBindings, () => `__env_loop_${ctx.state.nextEnvId++}`);
  const headerCtx: LoweringContext = { ...ctx, lexical: header.state };
  const initStmts: TopLevelStmt[] = [...header.prologue];
  if (initializer) {
    if (ts.isVariableDeclarationList(initializer)) {
      for (const declaration of initializer.declarations) {
        const value = declaration.initializer ? lowerExpression(declaration.initializer, headerCtx) : null;
        if (!ts.isIdentifier(declaration.name)) {
          if (value === null) throw unsupportedLoweringError("statement", node, ctx);
          initStmts.push(...lowerPatternBinding(declaration.name, value, headerCtx,
            (bindingName, bindingValue) => bindingDeclaration(bindingName, bindingValue, headerCtx)));
          continue;
        }
        const initName = renamedText(declaration.name, declaration.name.text, ctx);
        initStmts.push(...markTypedDecl(bindingDeclaration(initName, value, headerCtx), declaration, initName, ctx));
      }
    } else {
      initStmts.push({ kind: "expr", ir: lowerExpression(initializer, headerCtx) });
    }
  }
  const condition: IRNode = node.condition
    ? lowerExpression(node.condition, headerCtx)
    : { kind: "BooleanLiteral", value: true };
  let update: IRNode | null = node.incrementor ? lowerExpression(node.incrementor, headerCtx) : null;
  if (header.recordName !== null) {
    const copy = copyRecordExpression(header.recordName, headerBindings.filter((binding) => binding.captured).length);
    update = update === null
      ? copy
      : { kind: "Call", callee: { kind: "Identifier", name: NATIVE_SEQUENCE_INTRINSIC }, args: [copy, update] };
    // A closure in the initializer keeps the initializer's record; the first iteration gets a copy.
    if (initializer && containsFunctionLike(initializer)) initStmts.push({ kind: "expr", ir: copy });
  }
  const body = lowerBlockScope(getStatementsFromStatement(node.statement), headerCtx);
  return { kind: "for", init: initStmts, condition, update, body };
}

/**
 * `for (const x of xs)` / `for (const k in o)`. A captured iteration variable
 * lives in the body's record, created per iteration from a plain loop local; a
 * captured `var` or outer binding is written from that local.
 */
/**
 * Bytes of the code point whose UTF-8 lead byte is `lead` (1 to 4): the one copy of the rule in the lowering.
 * Its run-time twin is `__ntsc_string_code_points` (features/array/runtime/index.ts), which spread,
 * destructuring, `new Set(s)` and `Array.from(s)` need as a value: change both together (one fixture,
 * `string_spread_destructure.ts` / `for_of_string.ts`, covers 1 to 4 byte code points in each).
 */
function codePointWidth(lead: IRNode, loc: SourceLoc | undefined): IRNode {
  const below = (limit: number): IRNode => ({ kind: "Binary", op: "lt", left: lead, right: { kind: "Literal", value: limit, loc }, loc });
  const pick = (condition: IRNode, whenTrue: number, otherwise: IRNode): IRNode =>
    ({ kind: "Conditional", condition, consequent: { kind: "Literal", value: whenTrue, loc }, alternate: otherwise, loc });
  return pick(below(128), 1, pick(below(224), 2, pick(below(240), 3, { kind: "Literal", value: 4, loc })));
}

/**
 * `for (const ch of text)` over a string, inline: no array of code points, no runtime. The cursor moves to the
 * code point's end BEFORE the body (so `continue` needs no update), clamped to the byte length (a truncated
 * tail is the data's end, as in `__ntsc_string_code_points`).
 */
function lowerStringCodePointLoop(params: {
  text: IRNode;
  variable: string;
  body: TopLevelStmt[];
  ctx: LoweringContext;
  loc: SourceLoc | undefined;
}): TopLevelStmt {
  const { variable, body, ctx, loc } = params;
  const id = ctx.state.nextEnvId++;
  const names = { text: `__ntsc_str_text_${id}`, size: `__ntsc_str_size_${id}`, cursor: `__ntsc_str_cursor_${id}`, lead: `__ntsc_str_lead_${id}`, end: `__ntsc_str_end_${id}` };
  const read = (name: string): IRNode => ({ kind: "Identifier", name, loc });
  const num = (value: number): IRNode => ({ kind: "Literal", value, loc });
  const intrinsic = (name: string, args: IRNode[]): IRNode => typedCall(name, args, loc);
  const width = codePointWidth(read(names.lead), loc);
  const unclamped: IRNode = { kind: "Binary", op: "add", left: read(names.cursor), right: width, loc };
  const clamped: IRNode = {
    kind: "Conditional",
    condition: { kind: "Binary", op: "lt", left: unclamped, right: read(names.size), loc },
    consequent: unclamped,
    alternate: read(names.size),
    loc,
  };
  // An ASCII character is one of the ready strings of the emitter's table: nothing is allocated for it.
  const element: IRNode = {
    kind: "Conditional",
    condition: { kind: "Binary", op: "lt", left: read(names.lead), right: num(128), loc },
    consequent: intrinsic(NATIVE_TS_STRING_INTRINSICS.fromCodeUnitNative, [read(names.lead)]),
    alternate: intrinsic(NATIVE_TS_STRING_INTRINSICS.sliceNative, [read(names.text), read(names.cursor), read(names.end)]),
    loc,
  };
  const bindElement: TopLevelStmt = { kind: "decl", name: variable, initializer: element };
  return {
    kind: "for",
    init: [
      { kind: "decl", name: names.text, initializer: params.text },
      { kind: "decl", name: names.size, initializer: intrinsic(NATIVE_TS_STRING_INTRINSICS.byteLengthNative, [read(names.text)]) },
      { kind: "decl", name: names.cursor, initializer: num(0) },
    ],
    condition: { kind: "Binary", op: "lt", left: read(names.cursor), right: read(names.size), loc },
    update: null,
    body: [
      { kind: "decl", name: names.lead, initializer: intrinsic(NATIVE_TS_STRING_INTRINSICS.byteAtNative, [read(names.text), read(names.cursor)]) },
      { kind: "decl", name: names.end, initializer: clamped },
      bindElement,
      { kind: "expr", ir: { kind: "Assignment", op: "assign", target: { kind: "Identifier", name: names.cursor, loc }, value: read(names.end), loc } },
      ...body,
    ],
    loc,
  };
}

/** `for (const [name, value] of headers)`: Headers, FormData and URLSearchParams are walked by their entries. */
function entriesOf(collection: IRNode, loc: ReturnType<typeof getLoc>): IRNode {
  return { kind: "Call", callee: { kind: "MemberAccess", object: collection, property: "entries", computed: false, loc }, args: [], thisArg: collection, loc };
}

/**
 * An iteration source of a spread, a pattern or `new Set(s)`: a string is a VALUE here, its code points as an
 * array (`__ntsc_string_code_points` of the array runtime, woven only for programs that need it). `for...of`
 * walks a string inline instead (`lowerStringCodePointLoop`).
 */
function lowerIterationSource(expression: ts.Expression, ctx: LoweringContext): IRNode {
  const lowered = lowerExpression(expression, ctx);
  if (isWebIterable(expression, ctx.checkerByFile?.get(ctx.sourceFile.fileName))) return entriesOf(lowered, getLoc(expression));
  return nodeIsStringIterable(ctx.checkerByFile?.get(ctx.sourceFile.fileName), expression)
    ? typedCall(NATIVE_STRING_CODE_POINTS, [lowered], getLoc(expression))
    : typedArrayValues(expression, lowered, ctx);
}

/**
 * The arguments of a `new`: a spread makes them one run-time list (`spreadArgs`, as in a call). With
 * `iterateFirst`, a string first argument (`new Set(s)`) is walked by code point.
 */
function lowerNewArguments(
  node: ts.NewExpression,
  ctx: LoweringContext,
  iterateFirst = false,
): { args: IRNode[]; spreadArgs?: true } {
  const args = node.arguments ?? [];
  if (args.some((arg) => ts.isSpreadElement(arg))) {
    return { args: [lowerSpreadList(args, ctx, getLoc(node))], spreadArgs: true };
  }
  return { args: args.map((arg, index) => {
    if (index > 0 || !iterateFirst || walkOf(arg, ctx) !== "none") return lowerArgument(arg, ctx);
    const source = lowerIterationSource(arg, ctx);
    // The iterator of a Map has the shape of a Set's, so the checker takes it; the Set's runtime does not know it.
    return typeMembers(arg, ctx).some((member) => isNativeModuleType(member, ["NativeMapIterator"], "native:map")) ? listedValues(arg, source, ctx) : source;
  }) };
}

/**
 * `for await (const chunk of stream)`: the stream's own iterator, one `await` for each chunk, and its `return()`
 * on the way out, whatever that way is (after the last chunk it does nothing).
 */
function lowerAwaitLoop(params: {
  stream: IRNode;
  variable: string;
  label: string | undefined;
  body: TopLevelStmt[];
  ctx: LoweringContext;
  loc: SourceLoc | undefined;
}): TopLevelStmt[] {
  const { variable, ctx, loc } = params;
  const id = ctx.state.nextEnvId++;
  const walk: IRIdentifier = { kind: "Identifier", name: `__ntsc_await_walk_${id}`, loc };
  const step: IRIdentifier = { kind: "Identifier", name: `__ntsc_await_step_${id}`, loc };
  const call = (object: IRNode, property: string): IRNode =>
    ({ kind: "Call", callee: { kind: "MemberAccess", object, property, computed: false, loc }, args: [], thisArg: object, loc });
  const value: IRNode = { kind: "MemberAccess", object: step, property: "value", computed: false, loc };
  const element: TopLevelStmt = { kind: "decl", name: variable, initializer: value };
  return [
    { kind: "decl", name: walk.name, initializer: call(params.stream, "values") },
    {
      kind: "try",
      tryBody: [{
        kind: "while",
        condition: { kind: "BooleanLiteral", value: true },
        body: [
          { kind: "decl", name: step.name, initializer: { kind: "AwaitExpression", operand: call(walk, "next"), loc } },
          { kind: "if", condition: { kind: "MemberAccess", object: step, property: "done", computed: false, loc }, then: [{ kind: "break" }] },
          element,
          ...params.body,
        ],
        ...(params.label !== undefined ? { label: params.label } : {}),
        loc,
      }],
      finallyBlock: [{ kind: "expr", ir: { kind: "AwaitExpression", operand: call(walk, "return"), loc } }],
    },
  ];
}

function lowerIterationStatement(node: ts.ForInStatement | ts.ForOfStatement, ctx: LoweringContext): TopLevelStmt[] {
  const walksString = ts.isForOfStatement(node) && nodeIsStringIterable(ctx.checkerByFile?.get(ctx.sourceFile.fileName), node.expression);
  let collection = lowerExpression(node.expression, ctx);
  if (ts.isForOfStatement(node) && isWebIterable(node.expression, ctx.checkerByFile?.get(ctx.sourceFile.fileName))) {
    collection = entriesOf(collection, getLoc(node.expression));
  }
  const walksKeys = ts.isForInStatement(node) && collection.kind !== "ObjectLiteral" && !isNativeObjectsCall(node.expression, ctx);
  const extra: ScopeBinding[] = [];
  const bodyPrefix: TopLevelStmt[] = [];
  let variable: string;
  let reuseVariable = false;
  const throughLocal = (access: IRNode): string => {
    const local = `__ntsc_loop_value_${ctx.state.nextEnvId++}`;
    bodyPrefix.push({
      kind: "expr",
      ir: { kind: "Assignment", op: "assign", target: access as IRMemberAccess, value: { kind: "Identifier", name: local } },
    });
    return local;
  };
  let destructure: ((blockCtx: LoweringContext) => TopLevelStmt[]) | undefined;
  const declaredPattern = ts.isVariableDeclarationList(node.initializer) ? node.initializer.declarations[0]!.name : null;
  if (declaredPattern !== null && !ts.isIdentifier(declaredPattern)) {
    // `for (const [k, v] of xs)`: the element arrives in a plain local, then is destructured.
    const local = `__ntsc_loop_value_${ctx.state.nextEnvId++}`;
    variable = local;
    const declarationList = node.initializer as ts.VariableDeclarationList;
    if (isBlockScopedList(declarationList)) extra.push(...scopeBindings(patternDeclarations(declaredPattern, ctx), ctx));
    destructure = (blockCtx) => lowerPatternBinding(declaredPattern, { kind: "Identifier", name: local }, blockCtx,
      (bindingName, value) => bindingDeclaration(bindingName, value, blockCtx));
  } else if (ts.isVariableDeclarationList(node.initializer)) {
    const declared = node.initializer.declarations[0]!.name;
    variable = ts.isIdentifier(declared) ? renamedText(declared, declared.text, ctx) : declared.getText(ctx.sourceFile);
    if (isBlockScopedList(node.initializer) && ts.isIdentifier(declared)) {
      if (ctx.state.capturedVars.has(ntscDeclarationKey(declared))) {
        const local = `__ntsc_loop_value_${ctx.state.nextEnvId++}`;
        extra.push({ name: variable, captured: true, initial: { kind: "Identifier", name: local } });
        variable = local;
      } else {
        extra.push({ name: variable, captured: false });
      }
    } else {
      const resolved = resolveBinding(ctx.lexical, variable);
      if (resolved.kind === "captured") variable = throughLocal(resolved.access);
    }
  } else if (ts.isForInStatement(node) && !walksKeys) {
    variable = node.initializer.getText(ctx.sourceFile);
    reuseVariable = true;
    if (ts.isIdentifier(node.initializer)) {
      const resolved = resolveBinding(ctx.lexical, renamedText(node.initializer, node.initializer.text, ctx));
      if (resolved.kind === "captured") {
        variable = throughLocal(resolved.access);
        reuseVariable = false;
      }
    }
  } else {
    // `for (last of xs)`, `for (item.key in o)`, `for ([a, b] of pairs)`: what is written there is the program's, so the value goes through a local.
    variable = `__ntsc_loop_value_${ctx.state.nextEnvId++}`;
    bodyPrefix.push(...lowerAssignmentPattern(node.initializer, { kind: "Identifier", name: variable }, ctx));
  }
  // `for (k in v)` walks v's own enumerable keys at run time (a literal's are
  // known statically; native:objects' getObject keeps its own walk).
  if (walksKeys) {
    const keysCall: IRNode = {
      kind: "Call",
      callee: { kind: "Identifier", name: "__ntsc_object_for_in_keys", loc: getLoc(node.expression) },
      args: [collection],
      loc: getLoc(node.expression),
    };
    const keysBody = [...bodyPrefix, ...lowerBlockScope(getStatementsFromStatement(node.statement), ctx, extra, destructure)];
    return [{ kind: "forOf", variable, iterable: keysCall, body: keysBody }];
  }
  const holds = ts.isVariableDeclarationList(node.initializer) && isUsingList(node.initializer) ? node.initializer.declarations[0] : undefined;
  const around = holds === undefined ? undefined : (blockCtx: LoweringContext, rest: TopLevelStmt[]): TopLevelStmt[] => lowerHeld({
    value: bindingReference(renamedText(holds.name as ts.Identifier, holds.name.getText(ctx.sourceFile), ctx), blockCtx, undefined),
    held: heldBy(holds, ctx.checkerByFile?.get(ctx.sourceFile.fileName)), owed: undefined, last: true, rest, id: ctx.state.nextEnvId++,
  });
  const body = [...bodyPrefix, ...lowerBlockScope(getStatementsFromStatement(node.statement), ctx, extra, destructure, around)];
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName), awaits = ts.isForOfStatement(node) && node.awaitModifier !== undefined;
  const label = ts.isLabeledStatement(node.parent) ? node.parent.label.getText(ctx.sourceFile) : undefined;
  if (awaits && isWebAsyncIterable(node.expression, checker)) return lowerAwaitLoop({ stream: collection, variable, label, body, ctx, loc: getLoc(node) });
  if (walksString) return [lowerStringCodePointLoop({ text: collection, variable, body, ctx, loc: getLoc(node) })];
  const walk = awaits ? "own" : walkOf(node.expression, ctx);
  if (ts.isForOfStatement(node) && walk !== "none" && checker !== undefined) {
    const members = typeMembers(node.expression, ctx), declared = ts.isVariableDeclarationList(node.initializer) ? node.initializer.declarations[0] : undefined;
    const waits = awaits ? awaitWalk(members, checker) : undefined;
    return lowerIteratorLoop({
      bind: (value) => {
        const bound: TopLevelStmt = { kind: "decl", name: variable, initializer: value };
        return declared !== undefined && ts.isIdentifier(declared.name) ? markTypedDecl([bound], declared, variable, ctx) : [bound];
      },
      source: collectionValues(node.expression, collection, ctx), kind: walk, waits, returns: awaits || iteratorReturns(members, checker), generator: !awaits && walksGenerator(members, checker),
      variable, body, id: ctx.state.nextEnvId++, loc: getLoc(node), label,
    });
  }
  if (ts.isForOfStatement(node)) return [lowerCollectionLoop(node, collection, variable, body, ctx) ?? { kind: "forOf", variable, iterable: collection, body }];
  return [{ kind: "forIn", variable, reuseVariable, object: collection, body }];
}

/** `getObject()` of native:objects: the emitter walks its static table. */
function isNativeObjectsCall(expression: ts.Expression, ctx: LoweringContext): boolean {
  if (!ts.isCallExpression(expression) || !ts.isIdentifier(expression.expression)) return false;
  const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
  const symbol = checker?.getSymbolAtLocation(expression.expression);
  const declaration = symbol?.declarations?.[0];
  if (declaration === undefined || !ts.isImportSpecifier(declaration)) return false;
  const module = declaration.parent.parent.parent.moduleSpecifier;
  return ts.isStringLiteral(module) && module.text === "native:objects";
}

function getStatementsFromStatement(
  stmt: ts.Statement,
): readonly ts.Statement[] {
  if (ts.isBlock(stmt)) return stmt.statements;
  return [stmt];
}

type TopLevelStmt = import("../ir/nodes.ts").TopLevelStmt;

function addLabelToStatement<T extends TopLevelStmt & { label?: string }>(
  stmt: T,
  label: string,
): T {
  return { ...stmt, label };
}

/** Lower a TS statement to TopLevelStmt. Returns empty array for unsupported. */
export function lowerStatement(
  node: ts.Statement,
  ctx: LoweringContext,
): TopLevelStmt[] {
  if (ts.isExpressionStatement(node) &&
    ctx.nativeAbiRegistrationSites?.has(nativeAbiRegistrationSiteKey(node))) {
    return [];
  }
  if (ctx.unreached?.has(node) === true) return [];
  const lowered = lowerStatementInner(node, ctx);
  const owned = ctx.ownership !== undefined && ts.isSourceFile(node.parent) && !ts.isBlock(node) ? ctx.ownership.scopes.get(node) : undefined;
  const out = owned === undefined ? lowered : ownershipScope(owned, lowered);
  // Modulo "use raw": TODO statement (inclusive top-level) carrega a marca, para que
  // o emitter compile a inicializacao das constantes de modulo tambem em raw.
  if (sourceFileUsesRawLane(ctx.sourceFile)) {
    for (const st of out) st.rawLane = true;
  }
  return out;
}

function lowerStatementInner(
  node: ts.Statement,
  ctx: LoweringContext,
): TopLevelStmt[] {
  activeLocSourceFile = ctx.sourceFile;
  if (ts.isLabeledStatement(node)) {
    const label = node.label.getText(ctx.sourceFile);
    const inner = lowerStatement(node.statement, ctx);
    // A switch can be preceded by its case block's record: the label goes on the switch.
    const last = inner[inner.length - 1];
    if (last !== undefined) {
      const s = last;
      if (
        s.kind === "for" ||
        s.kind === "while" ||
        s.kind === "doWhile" ||
        s.kind === "forIn" ||
        s.kind === "forOf" ||
        s.kind === "switch"
      ) {
        return [
          ...inner.slice(0, -1),
          addLabelToStatement(s as TopLevelStmt & { label?: string }, label),
        ];
      }
    }
    return inner;
  }
  if (ts.isExpressionStatement(node)) {
    const pattern = destructuringAssignment(node.expression);
    if (pattern !== null) return lowerAssignmentPattern(pattern.left, lowerExpression(pattern.right, ctx), ctx);
    return [{ kind: "expr", ir: lowerExpression(node.expression, ctx) }];
  }
  if (ts.isFunctionDeclaration(node)) {
    // An overload signature has no runtime body: only the implementation is lowered.
    if (node.body === undefined && !hasModifier(node, ts.SyntaxKind.DeclareKeyword)) return [];
    const declaredName = node.name?.getText(ctx.sourceFile);
    if (!declaredName)
      throw new Error(`uma função declarada precisa de um nome at ${getErrorLoc(node, ctx)}`);
    const name = node.name ? renamedText(node.name, declaredName, ctx) : declaredName;
    // Dentro de outra funcao, uma declaracao e um BINDING LOCAL, nao uma funcao
    // de modulo: e assim que o valor-funcao chega ao escopo que o usa (mesmo
    // caminho do `const f = () => {}`). No topo do modulo segue virando funcao,
    // que e o que os simbolos exportados e a ABI dependem.
    if (node.parent !== undefined && !ts.isSourceFile(node.parent)) {
      // Nome SINTETICO para o valor-funcao, igual ao caminho de arrow
      // (__anon_arrow_N): o nome declarado fica so no binding. Reusar o nome do
      // usuario aqui fazia a captura de escopo quebrar (SIGSEGV) — o simbolo da
      // funcao e global no emitter, e um nome de auxiliar local colide.
      const localFnId = functionNumber(node, ctx);
      const localFnValue = lowerFunction(node, `__local_fn_${name}_${localFnId}`, ctx);
      // Se alguma closure irma usa esta auxiliar, ela e uma CAPTURADA: o valor
      // tem que ser escrito no slot do env, nao num local — igual ao que o
      // caminho de `const` faz. Sem isto o slot nascia undefined e a chamada
      // virava "attempted to call non-function".
      return bindingDeclaration(name, localFnValue, ctx);
    }
    const params: string[] = [];
    const paramKeys: string[] = [];
    const paramTypes: IRTypeHint[] = [];
    let restIndex: number | undefined;
    const patternParams: PatternParameter[] = [];
    for (const p of node.parameters) {
      if (isThisParameter(p)) continue;
      if (p.dotDotDotToken !== undefined) restIndex = params.length;
      if (ts.isIdentifier(p.name)) {
        params.push(p.name.getText(ctx.sourceFile));
        paramKeys.push(ntscDeclarationKey(p.name));
      } else {
        const synthetic = `__ntsc_param_${params.length}_${ctx.state.nextEnvId++}`;
        params.push(synthetic);
        paramKeys.push(synthetic);
        patternParams.push({ parameter: p, name: synthetic });
      }
      paramTypes.push(lowerParameterTypeHint(p, ctx));
    }
    const machineParams = lowerMachineParams(node), callThis = planCallThis(node, ctx);
    // A module function is called with no environment: only module globals are free in it.
    const capturedParams = params.filter((_p, index) => ctx.state.capturedVars.has(paramKeys[index] as string));
    const { bodyCtx, prologue } = enterFunctionScope(node, name, ctx, params, paramKeys, callThis, patternParams);
    const body = node.body
      ? lowerFunctionBodyStatements(getStatementsFromStatement(node.body), bodyCtx)
      : [];

    // abi.c / @abi("value") raw-ABI export (no env prepend, name kept verbatim).
    // Unlike a @jni class method there is no implicit env/thiz, so the ABI-kind
    // list has exactly one entry per source parameter (implicit param count == 0).
    let rawAbiFields: Partial<IRFunctionDeclaration> = {};
    const abiMetadata = getNativeAbiMetadata(node, ctx);
    if (abiMetadata) {
      const abiMode = abiMetadata.mode;
      // A raw-ABI function is called without a parent TS env, so a captured
      // PARAM (which the caller would have to thread through an env) is a hard
      // error. Captured LOCALS are fine — they route through a self-contained
      // local env built inside the function. Note the capture analysis is
      // name-based, so a top-level function's locals can be flagged as captured
      // purely from a name collision with an unrelated user closure; rejecting
      // that would make the runtime module fail to compile in innocent programs.
      if (capturedParams.length > 0) {
        throw new Error(
          `[lower] ${abiMode === "c" ? "abi.c" : '@abi("value")'} '${name}' não pode capturar parâmetros (é chamada sem env TS) em ${getErrorLoc(node, ctx)}`,
        );
      }
      if (abiMode === "value") {
        // Params/return are tagged Values passed through unchanged; no ABI-kind
        // classification needed. `raw-return` additionally untags the result.
        rawAbiFields = {
          rawAbi: "value",
          rawAbiRawReturn: abiMetadata.rawReturn,
          rawAbiRawParams: abiMetadata.rawParams,
        };
      } else {
        const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
        const kinds = node.parameters.map(
          (p) => lowerRawJniAbiKind(p.type, checker) ?? "jopaque",
        );
        const retAbiKind = lowerRawJniAbiKind(node.type, checker);
        assertAbiCKindsAllowed(kinds, retAbiKind, name, node, ctx);
        rawAbiFields = {
          rawAbi: "c",
          rawJniParamAbiKinds: kinds,
          rawJniReturnAbiKind: retAbiKind,
          rawJniReturnKind: retAbiKind === "jfloat" || retAbiKind === "jdouble" ? "number" : lowerRawJniReturnKind(node.type),
        };
      }
    }

    return [
      {
        kind: "function",
        name,
        params,
        // The checker sees a marked number, which is no type of the language.
        paramTypes: machineParams === undefined ? paramTypes : machineParams.map((): IRTypeHint => "number"),
        ...(machineParams === undefined ? {} : { machineParams }),
        ...lowerFunctionReturnType(node, ctx),
        ...suspension(node),
        ...(callThis ? { bindsThis: true } : {}),
        ...(restIndex !== undefined ? { restIndex } : {}),
        body: [...(callThis ? [callThis.decl] : []), ...takeTemporaries(bodyCtx.lexical), ...prologue, ...body],
        loc: getLoc(node),
        ...rawAbiFields,
        ...(sourceFileUsesRawLane(ctx.sourceFile) ? { rawLane: true } : {}),
      },
    ];
  }
  if (ts.isEnumDeclaration(node)) {
    const checker = ctx.checkerByFile?.get(ctx.sourceFile.fileName);
    if (checker === undefined || (checker.getSymbolAtLocation(node.name)?.declarations?.length ?? 1) > 1) {
      throw new Error(`[lower] o enum ${node.name.text} só pode ter uma declaração, em ${getErrorLoc(node, ctx)}`);
    }
    const name = renamedText(node.name, node.name.text, ctx), made = enumObject(node, checker, getLoc(node));
    return ts.isSourceFile(node.parent) ? [{ kind: "decl", name, initializer: made }] : bindingDeclaration(name, made, ctx);
  }
  if (ts.isClassDeclaration(node)) {
    const jniFqcn = getJniClassDecoratorFqcn(node);
    if (jniFqcn) {
      refuseUseOfJniClass(node, ctx);
      return lowerJniDecoratorClass(node, jniFqcn, ctx);
    }
    const declaredName = node.name?.getText(ctx.sourceFile);
    if (!declaredName || !node.name) {
      throw new Error(`uma classe declarada precisa de um nome at ${getErrorLoc(node, ctx)}`);
    }
    const name = renamedText(node.name, declaredName, ctx);
    const classValue = lowerClassLike(node, ctx);
    // A class inside a function or block that a closure captures lives in the
    // environment record, like a local function: written to its record slot,
    // not to a local the reads never see (the slot stayed undefined and `new`
    // called a non-function).
    if (node.parent !== undefined && !ts.isSourceFile(node.parent)) return bindingDeclaration(name, classValue, ctx);
    return [{ kind: "decl", name, initializer: classValue }];
  }
  if (ts.isReturnStatement(node)) {
    const value = node.expression
      ? lowerExpression(node.expression, ctx)
      : undefined;
    return [{ kind: "return", value, loc: getLoc(node) }];
  }
  if (ts.isVariableStatement(node)) {
    const stmts: TopLevelStmt[] = [];
    for (const decl of node.declarationList.declarations) {
      if (!ts.isIdentifier(decl.name)) {
        if (!decl.initializer) throw unsupportedLoweringError("statement", node, ctx);
        stmts.push(...lowerPatternBinding(decl.name, lowerExpression(decl.initializer, ctx), ctx,
          (name, value) => bindingDeclaration(name, value, ctx)));
        continue;
      }
      const name = renamedText(decl.name, decl.name.text, ctx);
      stmts.push(...markTypedDecl(bindingDeclaration(name, decl.initializer ? lowerExpression(decl.initializer, ctx) : null, ctx), decl, name, ctx));
    }
    return stmts;
  }
  // A standalone block (`case 1: { ... }`, `{ const x = 1; }`) is a scope and
  // nothing else: lowered as `if (true)`, whose branch is a scope in the emitter
  // and is transparent to break/continue.
  if (ts.isBlock(node)) {
    return [
      {
        kind: "if",
        condition: { kind: "BooleanLiteral", value: true },
        then: lowerBlockScope(node.statements, ctx),
        loc: getLoc(node),
      },
    ];
  }
  if (ts.isIfStatement(node)) {
    const thenStmts = lowerBlockScope(getStatementsFromStatement(node.thenStatement), ctx);
    const elseStmts = node.elseStatement
      ? lowerBlockScope(getStatementsFromStatement(node.elseStatement), ctx)
      : undefined;
    return [
      {
        kind: "if",
        condition: lowerExpression(node.expression, ctx),
        then: thenStmts,
        else: elseStmts,
      },
    ];
  }
  if (ts.isForStatement(node)) {
    return [lowerForStatement(node, ctx)];
  }
  if (ts.isForInStatement(node) || ts.isForOfStatement(node)) {
    return lowerIterationStatement(node, ctx);
  }
  if (ts.isWhileStatement(node)) {
    const condition = lowerExpression(node.expression, ctx);
    const bodyStmts = lowerBlockScope(getStatementsFromStatement(node.statement), ctx);
    return [{ kind: "while", condition, body: bodyStmts }];
  }
  if (ts.isDoStatement(node)) {
    const condition = lowerExpression(node.expression, ctx);
    const bodyStmts = lowerBlockScope(getStatementsFromStatement(node.statement), ctx);
    return [{ kind: "doWhile", condition, body: bodyStmts }];
  }
  if (ts.isSwitchStatement(node)) {
    const discriminant = lowerExpression(node.expression, ctx);
    // The case block is ONE scope for every clause; its record exists before the switch.
    const caseStatements = node.caseBlock.clauses.flatMap((clause) => [...clause.statements]);
    const entered = enterScope(
      ctx.lexical,
      scopeBindings(blockScopedDeclarations(caseStatements, ctx), ctx),
      () => `__env_block_${ctx.state.nextEnvId++}`,
    );
    const caseCtx: LoweringContext = { ...ctx, lexical: entered.state };
    const clauses: IRSwitchStatement["clauses"] = [];
    for (const clause of node.caseBlock.clauses) {
      if (ts.isCaseClause(clause)) {
        const body = lowerFunctionBodyStatements(clause.statements, caseCtx);
        clauses.push({
          type: "case",
          value: lowerExpression(clause.expression, caseCtx),
          body,
        });
      } else {
        const body = lowerFunctionBodyStatements(clause.statements, caseCtx);
        clauses.push({ type: "default", body });
      }
    }
    return [...entered.prologue, { kind: "switch", discriminant, clauses }];
  }
  if (node.kind === ts.SyntaxKind.BreakStatement) {
    const label = (node as ts.BreakStatement).label?.text;
    return [label ? { kind: "break", label } : { kind: "break" }];
  }
  if (node.kind === ts.SyntaxKind.ContinueStatement) {
    const label = (node as ts.ContinueStatement).label?.text;
    return [label ? { kind: "continue", label } : { kind: "continue" }];
  }
  if (ts.isTryStatement(node)) {
    const tryBody = lowerBlockScope(node.tryBlock.statements, ctx);
    let catchClause: IRTryStatement["catchClause"];
    if (node.catchClause) {
      let variable: string | undefined;
      const extra: ScopeBinding[] = [];
      const declared = node.catchClause.variableDeclaration?.name;
      if (declared && ts.isIdentifier(declared)) {
        variable = declared.getText(ctx.sourceFile);
        if (ctx.state.capturedVars.has(ntscDeclarationKey(declared))) {
          // A captured catch variable lives in the catch block's record; the
          // exception arrives in a plain local first.
          const caught = `__ntsc_caught_${ctx.state.nextEnvId++}`;
          extra.push({ name: variable, captured: true, initial: { kind: "Identifier", name: caught } });
          variable = caught;
        } else {
          extra.push({ name: variable, captured: false });
        }
      }
      const body = lowerBlockScope(node.catchClause.block.statements, ctx, extra);
      catchClause = { variable, body };
    }
    const finallyBlock = node.finallyBlock
      ? lowerBlockScope(node.finallyBlock.statements, ctx)
      : undefined;
    return [{ kind: "try", tryBody, catchClause, finallyBlock }];
  }
  if (ts.isThrowStatement(node)) {
    return [{ kind: "throw", expression: lowerExpression(node.expression, ctx) }];
  }
  if (ts.isImportDeclaration(node)) {
    return [];
  }
  if (ts.isInterfaceDeclaration(node)) {
    return [];
  }
  if (ts.isTypeAliasDeclaration(node)) {
    return [];
  }
  if (ts.isEmptyStatement(node) || (ts.isModuleDeclaration(node) && !namespaceHasValues(node))) {
    return [];
  }
  if (ts.isExportDeclaration(node)) {
    if (node.isTypeOnly) return [];
    const named = node.exportClause;
    if (!named || !ts.isNamedExports(named)) {
      throw unsupportedLoweringError("statement", node, ctx);
    }
    // export { ... } and export { ... } from "..." are compile-time/module-linking only.
    return [];
  }
  if (ts.isExportAssignment(node) && !node.isExportEquals) {
    // `export default name` exports that binding; any other expression is
    // evaluated here, in module order, into the module's default binding.
    if (ts.isIdentifier(node.expression)) return [];
    return [{ kind: "decl", name: defaultExportBindingName(ctx.sourceFile), initializer: lowerExpression(node.expression, ctx) }];
  }
  if (ts.canHaveModifiers(node)) {
    const mods = ts.getModifiers(node);
    if (mods?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)) {
      return [];
    }
  }
  throw unsupportedLoweringError("statement", node, ctx);
}
