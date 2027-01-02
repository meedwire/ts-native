/** Which of the values of `builtins.ts` a program may find where it uses a method by its name, by the type of the value. */
import ts from "typescript";
import { ITERATOR_MAKERS, BUILTINS, OBJECT_MEMBERS, type Builtin, type BuiltinId } from "./builtins.ts";

/** `value.method(...)`, `value.method` with no call, and `"method" in value`. */
export type Use = "call" | "read" | "in";
export interface Choice { readonly method: string; readonly builtins: readonly BuiltinId[] }
export interface Asked {
  readonly use: Use;
  /** One method, or the ones that a key in a variable may name. */
  readonly choices: readonly [Choice, ...Choice[]];
  /** The name is only known when the program runs. */
  readonly byKey: boolean;
  /** The call gives what is declared `Iterable`. */
  readonly listed: boolean;
}

const METHODS: ReadonlySet<string> = new Set(BUILTINS.flatMap((builtin) => [...builtin.methods]));
/** The ones that take a `RegExp` too, which is another function (features/regexp). */
const TAKE_PATTERN: ReadonlySet<string> = new Set(["replace", "replaceAll", "split"]);
/** What an index walks, and what may have `next()`. */
const LISTED: ReadonlySet<string> = new Set(["Iterable", "IterableIterator", "IteratorObject"]);
const PRIMITIVE = ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike | ts.TypeFlags.BigIntLike | ts.TypeFlags.ESSymbolLike;
const NOTHING = ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Void | ts.TypeFlags.Never;
const OPEN = ts.TypeFlags.Any | ts.TypeFlags.Unknown;

/** `__@iterator@123` is the name that the checker gives to `[Symbol.iterator]`. */
function memberName(symbol: ts.Symbol): string {
  const name = String(symbol.escapedName);
  return name.startsWith("__@") ? `@@${name.slice(3).split("@")[0]}` : ts.unescapeLeadingUnderscores(symbol.escapedName);
}

/** The signatures of a method, or nothing when the type of the property has none and is not one that says nothing of it. */
function signaturesOf(symbol: ts.Symbol, at: ts.Node, checker: ts.TypeChecker): readonly ts.Signature[] | null {
  const type = checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(symbol, at));
  const signatures = (type.isUnion() ? type.types : [type]).flatMap((part) => [...part.getCallSignatures()]);
  return signatures.length > 0 || (type.flags & (OPEN | ts.TypeFlags.NonPrimitive | ts.TypeFlags.TypeParameter)) !== 0 || checker.getPropertiesOfType(type).length === 0 && (type.flags & (PRIMITIVE | NOTHING)) === 0
    ? signatures : null;
}

const takesRest = (signature: ts.Signature): boolean => signature.parameters.some(({ valueDeclaration }) =>
  valueDeclaration !== undefined && ts.isParameter(valueDeclaration) && valueDeclaration.dotDotDotToken !== undefined);

/** Whether the type of a variable may hold `builtin`: it asks for nothing that it lacks. By name and count, so some that would not fit pass; none that fits is left out. */
function takes(type: ts.Type, builtin: Builtin, at: ts.Node, checker: ts.TypeChecker): boolean {
  if ((type.flags & (PRIMITIVE | NOTHING)) !== 0 || BUILTINS.some((one) => one.isType(type, checker))) return builtin.isType(type, checker);
  if (type.getCallSignatures().length > 0 || type.getConstructSignatures().length > 0) return false;
  return checker.getPropertiesOfType(type).every((property) => {
    const name = memberName(property);
    if ((property.flags & ts.SymbolFlags.Optional) !== 0 || OBJECT_MEMBERS.has(name)) return true;
    if (!builtin.members.has(name)) return false;
    if (!builtin.methods.has(name)) return true;
    const signatures = signaturesOf(property, at, checker), needs = builtin.needs !== undefined && Object.hasOwn(builtin.needs, name) ? builtin.needs[name] : undefined;
    return signatures !== null && (needs === undefined || signatures.length === 0 || signatures.some((one) => takesRest(one) || one.parameters.length >= needs));
  });
}

/** The method is the one that any object has, not one that the type writes. */
function isOfObject(type: ts.Type, name: string, at: ts.Node, checker: ts.TypeChecker): boolean {
  return (type.flags & PRIMITIVE) !== 0 || checker.getPropertyOfType(type, name) === undefined || BUILTINS.some((one) => one.isType(type, checker)) ||
    takes(type, { ...BUILTINS[BUILTINS.length - 1]!, members: OBJECT_MEMBERS }, at, checker);
}

function builtinsOf(use: Use, method: string, written: ts.Type, at: ts.Node, checker: ts.TypeChecker): readonly BuiltinId[] {
  const type = checker.getNonNullableType(checker.getBaseConstraintOfType(written) ?? written);
  // The pass of the type writes a call of its own, or the value is a boolean, whose text is made where it is asked.
  if ((type.flags & OPEN) !== 0 || use === "call" && ((type.flags & PRIMITIVE) !== 0 || BUILTINS.some((builtin) => builtin.isType(type, checker)))) return [];
  // The type of a field that is no function says that none of these is there.
  const member = checker.getPropertyOfType(type, method);
  if (member !== undefined && signaturesOf(member, at, checker) === null) return [];
  const parts = type.isUnion() ? type.types : [type];
  return BUILTINS.filter((builtin) => {
    if (!builtin.methods.has(method)) return false;
    return builtin.id === "any" ? (method === "toString" || method === "valueOf") && parts.some((part) => isOfObject(part, method, at, checker))
      : parts.some((part) => takes(part, builtin, at, checker));
  }).map((builtin) => builtin.id);
}

/** A name that is written, and not a variable that holds one. */
const isName = ({ parent }: ts.Identifier): boolean => !ts.isElementAccessExpression(parent) && !ts.isBinaryExpression(parent);

/** The names that a key may have: one that is written, or the ones of its type. */
function namesOf(key: ts.Node, checker: ts.TypeChecker): readonly string[] {
  if (ts.isStringLiteralLike(key) || ts.isIdentifier(key) && isName(key)) return [key.text];
  const type = checker.getTypeAtLocation(ts.isComputedPropertyName(key) ? key.expression : key), parts = type.isUnion() ? type.types : [type];
  return parts.flatMap((part) => part.isStringLiteral() ? [part.value] : []);
}

/** What a pattern takes by this name and from what, in `const { name } = value` and in `({ name } = value)`. */
function takenBy(node: ts.Node, checker: ts.TypeChecker): { key: ts.PropertyName; from: ts.Type } | null {
  if (ts.isBindingElement(node)) {
    const key = node.propertyName ?? node.name;
    return ts.isObjectBindingPattern(node.parent) && !ts.isObjectBindingPattern(key) && !ts.isArrayBindingPattern(key) ? { key, from: checker.getTypeAtLocation(node.parent) } : null;
  }
  return ts.isShorthandPropertyAssignment(node) || ts.isPropertyAssignment(node) ? { key: node.name, from: checker.getTypeAtLocation(node.parent) } : null;
}

/** What the program asks at `node`, or nothing where the type says which value it is, or where it is one that keeps its methods. */
export function askedAt(node: ts.Node, checker: ts.TypeChecker): Asked | null {
  const given = (use: Use, key: ts.Node, type: () => ts.Type, listed = false): Asked | null => {
    const names = namesOf(key, checker), known = names.filter((name) => METHODS.has(name));
    if (known.length === 0) return null;
    const value = type(), [first, ...others] = known.map((method) => ({ method, builtins: builtinsOf(use, method, value, node, checker) })).filter((choice) => choice.builtins.length > 0);
    return first === undefined ? null : { use, choices: [first, ...others], byKey: names.length > 1, listed };
  };
  if (ts.isBinaryExpression(node)) {
    return node.operatorToken.kind === ts.SyntaxKind.InKeyword ? given("in", node.left, () => checker.getTypeAtLocation(node.right)) : null;
  }
  const taken = takenBy(node, checker);
  if (taken !== null) return given("read", taken.key, () => taken.from);
  if (!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) return null;
  const receiver = node.expression.kind, key = ts.isPropertyAccessExpression(node) ? node.name : node.argumentExpression;
  if (receiver === ts.SyntaxKind.ThisKeyword || receiver === ts.SyntaxKind.SuperKeyword) return null;
  const typeOfValue = (): ts.Type => checker.getTypeAtLocation(node.expression);
  const call = ts.isCallExpression(node.parent) && node.parent.expression === node ? node.parent : null;
  if (call === null) return given("read", key, typeOfValue);
  const asked = given("call", key, typeOfValue), first = call.arguments[0];
  if (asked === null) return null;
  const { method } = asked.choices[0], result = ITERATOR_MAKERS.has(method) ? checker.getTypeAtLocation(call).getSymbol() : undefined;
  const isPattern = TAKE_PATTERN.has(method) && first !== undefined && (checker.getTypeAtLocation(first).flags & ts.TypeFlags.StringLike) === 0;
  const [choice, ...others] = asked.choices;
  return {
    ...asked, listed: result !== undefined && LISTED.has(result.name),
    choices: isPattern && !asked.byKey ? [{ method, builtins: choice.builtins.filter((id) => id !== "string") }] : [choice, ...others],
  };
}
