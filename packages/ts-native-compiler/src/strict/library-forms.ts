/**
 * Calls of the standard library that work in some forms and not in others: the form that the types do not prove, or that the runtime cannot keep,
 * is refused with what it is and what to write. A form that is accepted does what JavaScript does.
 */
import ts from "typescript";
import { readDefineProperty, readSetPrototype, refusedCreate, refusedGetPrototype } from "../features/globals/object-forms.ts";
import { isStructuredClone, refusedClone } from "../features/globals/structured-clone.ts";
import { builtinErrorIndex } from "../features/ts/catalog.ts";
import { errorCause } from "../parser/lower.ts";
import { typeIsTypedArray } from "../parser/typed-array-type.ts";

const IN = "não é suportado no ts-native";

function isFunction(type: ts.Type, checker: ts.TypeChecker): boolean {
  return checker.getSignaturesOfType(type, ts.SignatureKind.Call).length > 0 || checker.getSignaturesOfType(type, ts.SignatureKind.Construct).length > 0;
}

function partsOf(type: ts.Type): readonly ts.Type[] {
  return type.isUnion() ? type.types : [type];
}

/** The `name` of `Object.name(...)` of the standard library, or null. */
export function objectStatic(node: ts.CallExpression, checker: ts.TypeChecker): string | null {
  const { expression: callee } = node;
  if (!ts.isPropertyAccessExpression(callee) || !ts.isIdentifier(callee.expression) || callee.expression.text !== "Object") return null;
  return checker.getSymbolAtLocation(callee.expression)?.declarations?.every((one) => one.getSourceFile().isDeclarationFile) === true ? callee.name.text : null;
}

function freezeForm(argument: ts.Expression, checker: ts.TypeChecker): string | null {
  const parts = partsOf(checker.getTypeAtLocation(argument));
  if (parts.some((part) => isFunction(part, checker))) return `Object.freeze de uma função ou classe ${IN}; congele um objeto que a guarde: Object.freeze({ f })`;
  if (parts.some((part) => typeIsTypedArray(part, checker, 0))) return "Object.freeze de uma lista de bytes ou de números binários é um TypeError no JavaScript; passe uma cópia (`bytes.slice()`) a quem não pode mudar a original";
  const inside = parts.map((part) => part.getSymbol()).find((symbol) => symbol !== undefined && KEEPS_INSIDE.has(symbol.name) && symbol.declarations?.some((one) => one.getSourceFile().isDeclarationFile) === true);
  if (inside !== undefined) return `Object.freeze de \`${inside.name}\` ${IN}: nem no JavaScript ele impede \`set\`, \`add\` ou \`setTime\`, porque o conteúdo não são propriedades; ${KEEPS_INSIDE.get(inside.name)}`;
  return null;
}

/** What they hold is not in properties. */
const KEEPS_INSIDE = new Map([
  ["Map", "use o tipo `ReadonlyMap`"], ["Set", "use o tipo `ReadonlySet`"], ["Date", "guarde o número de `getTime()`"], ["RegExp", "guarde o texto do padrão"],
]);

const textOf = (read: object | string): string | null => (typeof read === "string" ? read : null);

/**
 * `{ cause }` of an error: only what `new Error(message, { cause })` writes is kept (`features/globals/runtime/error-cause.ts`); the constructor of a class
 * of the program that extends an error takes the message alone.
 */
export function refusedErrorOptions(node: ts.Node, checker: ts.TypeChecker): string | null {
  if (!ts.isNewExpression(node) && !ts.isCallExpression(node) || (node.arguments?.length ?? 0) < 2) return null;
  const signature = checker.getResolvedSignature(node);
  if (signature?.declaration?.getSourceFile().hasNoDefaultLib !== true) return null;
  const at = signature.parameters.findIndex((parameter) => checker.getNonNullableType(checker.getTypeOfSymbol(parameter)).symbol?.name === "ErrorOptions");
  const options = at < 0 ? undefined : node.arguments?.[at];
  if (options === undefined) return null;
  const { expression } = node;
  if (ts.isIdentifier(expression) && builtinErrorIndex(expression.text) >= 0 && checker.getSymbolAtLocation(expression)?.declarations?.every((one) => one.getSourceFile().hasNoDefaultLib) === true) {
    return errorCause(expression.text, node.arguments ?? []) === null ? `A opção \`cause\` de um erro precisa estar escrita na chamada: \`new ${expression.text}(mensagem, { cause: erro })\`` : null;
  }
  return `A opção \`cause\` numa classe sua que estende um erro ainda ${IN}; declare o campo na classe (\`override cause: unknown\`) e guarde o valor no construtor, depois de \`super(mensagem)\``;
}

/** Why this form of the call is not taken, or null. */
export function refusedLibraryForm(node: ts.CallExpression, checker: ts.TypeChecker): string | null {
  const [first] = node.arguments;
  if (first === undefined) return null;
  if (isStructuredClone(node, checker)) return refusedClone(node, checker);
  switch (objectStatic(node, checker)) {
    case "freeze": return freezeForm(first, checker);
    case "create": return refusedCreate(node, checker);
    case "getPrototypeOf": return refusedGetPrototype(node, checker);
    case "setPrototypeOf": return textOf(readSetPrototype(node, checker));
    case "defineProperty": return textOf(readDefineProperty(node, checker));
    default: return null;
  }
}

/** Functions of the library that only work when called: what they take is checked in the call. */
const ONLY_CALLED = new Map([["structuredClone", "(valor) => structuredClone(valor)"]]);

const BIG_INSTEAD = "`number` é exato até 2^53 (Number.MAX_SAFE_INTEGER); para mais, guarde em `string` ou em partes, e dinheiro em centavos";

/** The operators that would work on the digits of a `bigint`, or compare them. */
const ON_DIGITS = new Set([
  ts.SyntaxKind.PlusToken, ts.SyntaxKind.MinusToken, ts.SyntaxKind.AsteriskToken, ts.SyntaxKind.SlashToken, ts.SyntaxKind.PercentToken, ts.SyntaxKind.AsteriskAsteriskToken,
  ts.SyntaxKind.AmpersandToken, ts.SyntaxKind.BarToken, ts.SyntaxKind.CaretToken, ts.SyntaxKind.LessThanLessThanToken, ts.SyntaxKind.GreaterThanGreaterThanToken,
  ts.SyntaxKind.PlusEqualsToken, ts.SyntaxKind.MinusEqualsToken, ts.SyntaxKind.AsteriskEqualsToken, ts.SyntaxKind.SlashEqualsToken, ts.SyntaxKind.PercentEqualsToken,
  ts.SyntaxKind.AsteriskAsteriskEqualsToken, ts.SyntaxKind.AmpersandEqualsToken, ts.SyntaxKind.BarEqualsToken, ts.SyntaxKind.CaretEqualsToken,
  ts.SyntaxKind.LessThanLessThanEqualsToken, ts.SyntaxKind.GreaterThanGreaterThanEqualsToken,
  ts.SyntaxKind.LessThanToken, ts.SyntaxKind.LessThanEqualsToken, ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.GreaterThanEqualsToken,
  ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken,
]);

const isBig = (node: ts.Expression, checker: ts.TypeChecker): boolean => (checker.getTypeAtLocation(node).flags & ts.TypeFlags.BigIntLike) !== 0;

/** There is no integer of any size: 64 bits would overflow in silence, and a `bigint` that C or Java gives is only kept and given back. */
export function refusedBigInt(node: ts.Node, checker: ts.TypeChecker): string | null {
  if (ts.isBigIntLiteral(node)) return ts.isLiteralTypeNode(node.parent) || ts.isPrefixUnaryExpression(node.parent) && ts.isLiteralTypeNode(node.parent.parent) ? null : `O literal bigint \`${node.text}\` ${IN}: não há inteiro de tamanho livre, e 64 bits estourariam calados; ${BIG_INSTEAD}`;
  if (ts.isIdentifier(node) && node.text === "BigInt") {
    const { parent } = node;
    if (ts.isTypeNode(parent) || ts.isPropertyAccessExpression(parent) && parent.name === node || ts.isPropertyAssignment(parent) && parent.name === node) return null;
    if (checker.getSymbolAtLocation(node)?.declarations?.[0]?.getSourceFile().hasNoDefaultLib !== true) return null;
    return `\`BigInt\` ${IN}: não há inteiro de tamanho livre, e 64 bits estourariam calados; ${BIG_INSTEAD}`;
  }
  const digits = ts.isBinaryExpression(node) ? ON_DIGITS.has(node.operatorToken.kind) && isBig(node.left, checker) && isBig(node.right, checker)
    : (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) && node.operator !== ts.SyntaxKind.ExclamationToken && !ts.isBigIntLiteral(node.operand) && isBig(node.operand, checker);
  return digits ? `Conta ou comparação com \`bigint\` ${IN}: o que vem do código nativo só se guarda e se devolve a ele; ${BIG_INSTEAD}` : null;
}

/** Why this name cannot be a value, or null. */
export function refusedLibraryValue(node: ts.Identifier, checker: ts.TypeChecker): string | null {
  const instead = ONLY_CALLED.get(node.text), { parent } = node;
  if (instead === undefined || ts.isCallExpression(parent) && parent.expression === node || ts.isTypeQueryNode(parent) || ts.isPropertyAccessExpression(parent) && parent.name === node) return null;
  const declarations = checker.getSymbolAtLocation(node)?.declarations;
  if (ts.isPropertyAssignment(parent) && parent.name === node || declarations?.every((one) => one.getSourceFile().isDeclarationFile && ts.isFunctionDeclaration(one)) !== true) return null;
  return `\`${node.text}\` como valor ${IN}, porque o tipo do que ele recebe é conferido na chamada; escreva \`${instead}\``;
}
