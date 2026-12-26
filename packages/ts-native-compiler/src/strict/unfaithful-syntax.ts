/**
 * Syntax the lowering takes but would not run as JavaScript does. Each case is a diagnostic: a program either means the
 * same as in JavaScript or does not compile.
 */
import { propertyKeyText } from "../parser/property-key.ts";
import ts from "typescript";
import { isNativeModuleType } from "../optimizer/native-typed-receiver.ts";
import { typeIsTypedArray } from "../parser/typed-array-type.ts";

function isScope(node: ts.Node): boolean {
  return ts.isBlock(node) || ts.isCaseBlock(node) || ts.isForStatement(node) || ts.isForInStatement(node) || ts.isForOfStatement(node);
}

/** Every binding is lowered in the block that declares it; a `var` seen from outside its block needs the function's scope. */
function leavesItsBlock(node: ts.VariableDeclaration, checker: ts.TypeChecker): boolean {
  if (!ts.isIdentifier(node.name) || !ts.isVariableDeclarationList(node.parent) || (node.parent.flags & ts.NodeFlags.BlockScoped) !== 0) return false;
  let block: ts.Node = node.parent;
  while (!isScope(block) && !ts.isSourceFile(block)) block = block.parent;
  let owner = block;
  while (!ts.isSourceFile(owner) && !ts.isFunctionLike(owner.parent)) owner = owner.parent;
  if (block === owner) return false;
  const name = node.name.text, symbol = checker.getSymbolAtLocation(node.name);
  if (symbol === undefined || (symbol.declarations?.length ?? 0) > 1) return true;
  const seen = (one: ts.Node): boolean => {
    if (one === block) return false;
    if (ts.isIdentifier(one) && one.text === name) return checker.getSymbolAtLocation(one) === symbol;
    return ts.forEachChild(one, seen) === true;
  };
  return seen(owner);
}

function isOutsideFunctions(node: ts.Node): boolean {
  let around = node.parent;
  while (!ts.isSourceFile(around) && !ts.isFunctionLike(around)) around = around.parent;
  return ts.isSourceFile(around);
}

function isTemplateStrings(type: ts.Type | undefined): boolean {
  return type?.getSymbol()?.name === "TemplateStringsArray";
}

/** The strings of a tagged template are an object with indices, `length` and `raw`, not an array: no array method, no `for...of`. */
function usesTemplateStringsAsArray(node: ts.Expression, checker: ts.TypeChecker): boolean {
  // The name of a tag is not a value: asking for its type records an error in the checker.
  const parent = node.parent;
  if (ts.isJsxOpeningLikeElement(parent) || ts.isJsxClosingElement(parent)) return false;
  const raw = ts.isPropertyAccessExpression(node) && node.name.text === "raw" && isTemplateStrings(checker.getTypeAtLocation(node.expression));
  if (!raw && !(ts.isIdentifier(node) && isTemplateStrings(checker.getTypeAtLocation(node)))) return false;
  if (ts.isPropertyAccessExpression(parent)) return parent.expression === node && parent.name.text !== "length" && (raw || parent.name.text !== "raw");
  if (ts.isElementAccessExpression(parent)) return parent.expression !== node;
  if (ts.isParameter(parent) || ts.isExpressionStatement(parent)) return false;
  const wanted = checker.getContextualType(node);
  if (ts.isCallExpression(parent) && wanted !== undefined) return !isTemplateStrings(wanted) && (checker.isArrayType(wanted) || wanted.getNumberIndexType() !== undefined);
  return ts.isForOfStatement(parent) || ts.isSpreadElement(parent) || (ts.isVariableDeclaration(parent) && parent.name !== node && !isTemplateStrings(checker.getTypeAtLocation(parent.name)) && !raw);
}

const NOTHING: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.QuestionQuestionEqualsToken,
]);

function isNothing(node: ts.Expression): boolean {
  return node.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(node) && node.text === "undefined");
}

/** Whether what gives the value is declared as a pointer of `native:ffi`: to the checker, it is one more `number`. */
function isPointer(node: ts.Expression, checker: ts.TypeChecker): boolean {
  const named = (type: ts.TypeNode | ts.JSDocReturnTag | undefined): boolean =>
    type !== undefined && ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName) && (type.typeName.text === "ptr" || type.typeName.text === "voidptr");
  if (ts.isParenthesizedExpression(node)) return isPointer(node.expression, checker);
  if (ts.isCallExpression(node)) return named(checker.getResolvedSignature(node)?.declaration?.type);
  if (!ts.isIdentifier(node) && !ts.isPropertyAccessExpression(node)) return false;
  const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration;
  if (declaration === undefined || !(ts.isVariableDeclaration(declaration) || ts.isParameter(declaration) || ts.isPropertyDeclaration(declaration) || ts.isPropertySignature(declaration))) return false;
  if (declaration.type !== undefined) return named(declaration.type);
  return !ts.isPropertySignature(declaration) && declaration.initializer !== undefined && declaration.initializer !== node && isPointer(declaration.initializer, checker);
}

/** C says "no pointer" with the address zero, and a `ptr` is that number: asking it for `null` never answers yes. */
function asksPointerForNull(node: ts.BinaryExpression, checker: ts.TypeChecker): boolean {
  if (!NOTHING.has(node.operatorToken.kind)) return false;
  const coalesces = node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken || node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionEqualsToken;
  const asked = coalesces || isNothing(node.right) ? node.left : isNothing(node.left) ? node.right : undefined;
  return asked !== undefined && (checker.getTypeAtLocation(asked).flags & ts.TypeFlags.NumberLike) !== 0 && isPointer(asked, checker);
}

function isCollection(type: ts.Type): boolean {
  return isNativeModuleType(type, ["Map", "NativeMapIterator"], "native:map") || isNativeModuleType(type, ["Set", "NativeSetIterator"], "native:set");
}

/** A method of a `Map`, of a `Set` or of an iterator of one is a function of the runtime that its call names: there is no such property to read. */
function readsCollectionMethod(node: ts.Node, checker: ts.TypeChecker): boolean {
  if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
    return isCollection(checker.getTypeAtLocation(node.parent)) && checker.getTypeAtLocation(node.name).getCallSignatures().length > 0;
  }
  if (!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) return false;
  if (ts.isPropertyAccessExpression(node) && ts.isCallExpression(node.parent) && node.parent.expression === node) return false;
  return isCollection(checker.getNonNullableType(checker.getTypeAtLocation(node.expression))) && checker.getTypeAtLocation(node).getCallSignatures().length > 0;
}

const ITERABLES: ReadonlySet<string> = new Set(["Iterable", "IterableIterator", "Iterator", "IteratorObject"]);

function isArrayFrom(node: ts.Node): boolean {
  return ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "from" &&
    ts.isIdentifier(node.expression.expression) && node.expression.expression.text === "Array";
}

/** `new Uint8Array(x)`, `Uint8Array.from(x)`. */
function makesTypedArray(node: ts.Node, checker: ts.TypeChecker): boolean {
  const from = ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "from";
  return (from || ts.isNewExpression(node)) && typeIsTypedArray(checker.getTypeAtLocation(node), checker, 0);
}

/**
 * An `Iterable<T>` is walked by index, as an array: a `Map`, a `Set` or an iterator of one has no index and would be walked as empty, a typed
 * array gives no element that way, and a string gives its bytes. `Array.from` and what makes a typed array ask for the type of what they get.
 */
function entersIterable(node: ts.Expression, checker: ts.TypeChecker): boolean {
  if (!ts.isIdentifier(node) && !ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node) && !ts.isCallExpression(node) &&
    !ts.isNewExpression(node) && !ts.isAwaitExpression(node) && !ts.isStringLiteralLike(node) && !ts.isTemplateExpression(node)) return false;
  if (ts.isJsxOpeningLikeElement(node.parent) || ts.isJsxClosingElement(node.parent)) return false;
  const value = checker.getNonNullableType(checker.getTypeAtLocation(node));
  const isBytes = typeIsTypedArray(value, checker, 0);
  if (isBytes && makesTypedArray(node.parent, checker)) return false;
  // Its runtime splits a text into characters (`features/globals`).
  if ((value.flags & ts.TypeFlags.StringLike) !== 0 && ts.isNewExpression(node.parent) && node.parent.expression.getText() === "AggregateError") return false;
  const walkedOtherwise = isBytes || isCollection(value);
  if (!walkedOtherwise && (value.flags & ts.TypeFlags.StringLike) === 0) return false;
  const wanted = checker.getContextualType(node);
  if (wanted === undefined || isArrayFrom(node.parent)) return false;
  const parts = (wanted.isUnion() ? wanted.types : [wanted]).filter((part) => checker.isTypeAssignableTo(value, part));
  return parts.length > 0 && parts.every((part) => {
    const symbol = part.getSymbol();
    return symbol !== undefined && ITERABLES.has(symbol.name) && symbol.declarations?.[0]?.getSourceFile().hasNoDefaultLib === true;
  });
}

/** What is wrong with `node`, or null. */
export function unfaithfulSyntax(node: ts.Node, checker: ts.TypeChecker): string | null {
  if (ts.isVariableDeclaration(node) && leavesItsBlock(node, checker)) {
    return `\`var ${node.name.getText()}\` é usada fora do bloco que a declara; declare com \`let\` antes do bloco`;
  }
  if ((ts.isAwaitExpression(node) || (ts.isForOfStatement(node) && node.awaitModifier !== undefined)) && isOutsideFunctions(node)) {
    return "`await` no topo do módulo ainda não é suportado no modo TS Native Strong; ponha o código numa `async function main()` e chame `void main()`";
  }
  // What `using` frees has a `[Symbol.dispose]()`, which no class can declare here: only `null` would get past the types.
  if (ts.isVariableDeclarationList(node) && (node.flags & ts.NodeFlags.Using) !== 0) {
    return "`using` ainda não é suportado no modo TS Native Strong; libere o recurso com `try { … } finally { … }`";
  }
  if (ts.isRegularExpressionLiteral(node) && /\/[a-z]*[uv][a-z]*$/.test(node.text) && /\\p\{/i.test(node.text)) {
    return "`\\p{…}` em expressão regular ainda não é suportado; escreva as faixas de letras (`[a-zà-ú]`)";
  }
  if (ts.isBinaryExpression(node) && asksPointerForNull(node, checker)) {
    return "um `ptr` é um número e nunca é `null` nem `undefined`: o ponteiro nulo de C é o endereço 0; compare com `=== 0`";
  }
  if ((ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isMethodDeclaration(node)) && node.asteriskToken !== undefined) {
    return "função geradora (`function*`, `yield`) ainda não é suportada no modo TS Native Strong; devolva uma lista, ou receba uma função que é chamada a cada valor";
  }
  if (ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node)) {
    return ts.isObjectLiteralExpression(node.parent) ? "get/set em object literal ainda não são suportados no modo TS Native Strong; use uma classe ou um método" : null;
  }
  if (ts.isMethodDeclaration(node) && ts.isObjectLiteralExpression(node.parent) && propertyKeyText(node.name, checker) === null) {
    return "chave calculada em object literal só com uma constante no modo TS Native Strong; para chave que muda, use Map";
  }
  if (readsCollectionMethod(node, checker)) {
    return "um método de `Map`, `Set` ou de um iterador deles só pode ser chamado direto no valor (`mapa.get(chave)`), não lido como função; use uma arrow";
  }
  if (ts.isExpression(node) && entersIterable(node, checker)) {
    return "um `Iterable` é percorrido por índice no modo TS Native Strong, e este valor não é um array; passe `[...valor]` ou declare o tipo dele";
  }
  if (ts.isExpression(node) && usesTemplateStringsAsArray(node, checker)) {
    return "as strings de um tagged template só têm índice, `length` e `raw` no modo TS Native Strong; métodos de array e iteração não são suportados";
  }
  return null;
}
