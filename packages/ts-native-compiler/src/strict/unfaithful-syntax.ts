/**
 * Syntax the lowering takes but would not run as JavaScript does. Each case is a diagnostic: a program either means the
 * same as in JavaScript or does not compile.
 */
import { awaitWalk, walkKind, walksBySystem } from "../parser/own-iterator.ts";
import { symbolKey, propertyKeyText } from "../parser/property-key.ts";
import ts from "typescript";
import { ASYNC_DISPOSE_KEY, DISPOSE_KEY, ITERATOR_KEY } from "../ir/private-key.ts";
import { narrowParameter } from "../features/ffi/foreign-call.ts";
import { propertyProblem } from "../features/regexp/properties.ts";
import { isNativeModuleType } from "../optimizer/native-typed-receiver.ts";
import { typeIsTypedArray } from "../parser/typed-array-type.ts";
import { isUsingList } from "../parser/using.ts";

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

/** The parameter of a C function that would get an address without its high bits, as the program wrote it, or null. */
function cutPointer(call: ts.CallExpression, checker: ts.TypeChecker): string | null {
  for (const [at, argument] of call.arguments.entries()) {
    const parameter = isPointer(argument, checker) ? narrowParameter(call, at, checker) : null;
    if (parameter !== null) return parameter.getText();
  }
  return null;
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

/** `Array.from(x)` and `Object.groupBy(x, f)`: the lowering lists what they are given. */
function listsItsArgument(node: ts.Node): boolean {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression) || !ts.isIdentifier(node.expression.expression)) return false;
  const { name, expression: owner } = node.expression;
  return owner.text === "Array" && name.text === "from" || owner.text === "Object" && name.text === "groupBy";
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
  if (wanted === undefined || listsItsArgument(node.parent)) return false;
  const parts = (wanted.isUnion() ? wanted.types : [wanted]).filter((part) => checker.isTypeAssignableTo(value, part));
  return parts.length > 0 && parts.every((part) => {
    const symbol = part.getSymbol();
    return symbol !== undefined && ITERABLES.has(symbol.name) && symbol.declarations?.[0]?.getSourceFile().hasNoDefaultLib === true;
  });
}

/** The names of what the language can walk, which a value of the program can also have. */
const WALKED: ReadonlySet<string> = new Set(["Iterable", "IterableIterator", "AsyncIterable", "AsyncIterableIterator"]);

/** The types of the library that a value of the program can have. */
const OPEN_TYPES: ReadonlySet<string> = new Set([...WALKED, "Disposable", "AsyncDisposable"]);

/** The type is an iterator that the language makes (a generator, `lista.values()`): the library says that `using` ends it, and its object has no such method. */
function freesBySystem(type: ts.Type, checker: ts.TypeChecker): boolean {
  return partsOf(type).some((part) => {
    const symbols = checker.getPropertiesOfType(checker.getApparentType(part));
    const ofLibrary = (name: string, taken: (parent: ts.Node) => boolean): boolean => symbols.some((symbol) =>
      symbol.escapedName.toString().startsWith(`__@${name}@`) && symbol.declarations?.every((one) => one.getSourceFile().isDeclarationFile && taken(one.parent)) === true);
    const isIterator = (parent: ts.Node): boolean => ts.isInterfaceDeclaration(parent) && !WALKED.has(parent.name.text);
    return (ofLibrary("dispose", () => true) && ofLibrary("iterator", isIterator)) || (ofLibrary("asyncDispose", () => true) && ofLibrary("asyncIterator", isIterator));
  });
}
const FREED_BY_SYSTEM = "um gerador ou outro iterador da linguagem ainda não é liberado por `using`; chame o `return()` dele em `try { … } finally { … }`";

/** Such an iterator where a `Disposable` goes. */
function entersDisposable(node: ts.Expression, checker: ts.TypeChecker): boolean {
  const type = checker.getTypeAtLocation(node);
  // By its name first: this is asked of every expression.
  if (!partsOf(type).some((part) => /Iterator|Generator/.test(part.symbol?.name ?? "")) || !freesBySystem(type, checker)) return false;
  const wanted = takenAs(node, checker);
  return wanted !== undefined && partsOf(wanted).some((part) => !freesBySystem(part, checker) &&
    checker.getPropertiesOfType(checker.getApparentType(part)).some((property) => /^__@(dispose|asyncDispose)@/.test(property.escapedName.toString())));
}

/**
 * A copy of the keys of `node` that would lose its method of a symbol: `{ ...held }`, `Object.assign(to, held)`, `const { a, ...rest } = held`.
 * In JavaScript the copy has the one an object literal writes, and not the one of a class; a type of the program tells which, an interface does not.
 */
function losesOwnSymbol(node: ts.Node, checker: ts.TypeChecker): boolean {
  const copied = ts.isSpreadAssignment(node) ? [node.expression]
    : ts.isBindingElement(node) && node.dotDotDotToken !== undefined && ts.isObjectBindingPattern(node.parent) ? [node.name]
    : ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "assign" &&
      ts.isIdentifier(node.expression.expression) && node.expression.expression.text === "Object" ? node.arguments.slice(1)
    : [];
  return copied.some((from) => partsOf(checker.getTypeAtLocation(from)).some((part) => checker.getPropertiesOfType(checker.getApparentType(part)).some((property) =>
    /^__@(iterator|asyncIterator|dispose|asyncDispose)@/.test(property.escapedName.toString()) && property.declarations?.some(({ parent }) =>
      !ts.isClassLike(parent) && (!parent.getSourceFile().isDeclarationFile || (ts.isInterfaceDeclaration(parent) && OPEN_TYPES.has(parent.name.text)))) === true)));
}

/** `[Symbol.dispose]() { … }`, or its call. */
function namesOwnDispose(node: ts.Expression, checker: ts.TypeChecker): boolean {
  const { parent } = node;
  if (ts.isComputedPropertyName(parent)) return !ts.isAccessor(parent.parent);
  return isCalledMember(parent) && !freesBySystem(checker.getNonNullableType(checker.getTypeAtLocation(parent.expression)), checker);
}

const isCalledMember = (node: ts.Node): node is ts.ElementAccessExpression =>
  ts.isElementAccessExpression(node) && ts.isCallExpression(node.parent) && node.parent.expression === node;

/** `[Symbol.iterator]() { … }`, or the call of one that the program declares. */
function namesOwnIterator(node: ts.Expression, checker: ts.TypeChecker): boolean {
  const { parent } = node;
  if (ts.isComputedPropertyName(parent)) return !ts.isAccessor(parent.parent);
  if (!isCalledMember(parent)) return false;
  const walked = checker.getNonNullableType(checker.getTypeAtLocation(parent.expression));
  return symbolKey(node) === ITERATOR_KEY ? walkKind([walked], checker) === "own" : !walksBySystem(walked, checker);
}

const partsOf = (type: ts.Type): readonly ts.Type[] => type.isUnion() ? type.types : [type];

/** The name of a JSX tag is not a value: asked for its type, the checker would record an error on it. */
function isTagName(node: ts.Expression): boolean {
  const { parent } = node;
  return (ts.isJsxOpeningLikeElement(parent) || ts.isJsxClosingElement(parent)) && parent.tagName === node;
}

/** The type of the place that takes the value of `node`, when it has one. */
function takenAs(node: ts.Expression, checker: ts.TypeChecker): ts.Type | undefined {
  const { parent } = node;
  if (ts.isShorthandPropertyAssignment(parent) && parent.name === node) {
    const object = checker.getContextualType(parent.parent), property = object && checker.getPropertyOfType(checker.getNonNullableType(object), parent.name.text);
    return property && checker.getTypeOfSymbolAtLocation(property, node);
  }
  if ((ts.isSatisfiesExpression(parent) || ts.isAsExpression(parent)) && !ts.isConstTypeReference(parent.type)) return checker.getTypeFromTypeNode(parent.type);
  if (ts.isBindingElement(parent) && parent.initializer === node) return checker.getTypeAtLocation(parent);
  if (ts.isBinaryExpression(parent) && parent.right === node && parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment) return checker.getTypeAtLocation(parent.left);
  return checker.getContextualType(node);
}

/** A `ReadableStream` where any async iterable goes: its walk is made for the loop that names it. */
function entersAsyncIterable(node: ts.Expression, checker: ts.TypeChecker): boolean {
  const { parent } = node, parts = partsOf(checker.getNonNullableType(checker.getTypeAtLocation(node)));
  if (!parts.some((part) => walksBySystem(part, checker))) return false;
  if (ts.isForOfStatement(parent) && parent.expression === node) return parts.length > 1;
  if (ts.isYieldExpression(parent)) return parent.asteriskToken !== undefined;
  const wanted = takenAs(node, checker);
  return wanted !== undefined && partsOf(wanted).some((part) => awaitWalk([part], checker) === "async" && !walksBySystem(part, checker));
}

function mayBeText(node: ts.Expression, checker: ts.TypeChecker): boolean {
  return partsOf(checker.getTypeAtLocation(node)).some((part) => (part.flags & ts.TypeFlags.StringLike) !== 0);
}

/** What is wrong with `node`, or null. */
export function unfaithfulSyntax(node: ts.Node, checker: ts.TypeChecker): string | null {
  if (ts.isVariableDeclaration(node) && leavesItsBlock(node, checker)) {
    return `\`var ${node.name.getText()}\` é usada fora do bloco que a declara; declare com \`let\` antes do bloco`;
  }
  if (isUsingList(node)) {
    if (ts.isForStatement(node.parent)) return "`using` no cabeçalho de um `for (;;)` ainda não é suportado; declare antes do laço, em um bloco: `{ using x = …; for (…) { … } }`";
    if (ts.isVariableStatement(node.parent) && (ts.isSourceFile(node.parent.parent) || ts.isCaseOrDefaultClause(node.parent.parent))) return "`using` fora de um bloco ainda não é suportado; ponha em um bloco o trecho que usa o recurso: `{ using x = …; … }`";
    if (node.declarations.some((one) => freesBySystem(checker.getTypeAtLocation(one), checker))) return FREED_BY_SYSTEM;
  }
  const property = propertyProblem(node, checker);
  if (property !== null) return property;
  if (ts.isBinaryExpression(node) && asksPointerForNull(node, checker)) {
    return "um `ptr` é um número e nunca é `null` nem `undefined`: o ponteiro nulo de C é o endereço 0; compare com `=== 0`";
  }
  if (ts.isCallExpression(node)) {
    const cut = cutPointer(node, checker);
    if (cut !== null) return `um \`ptr\` tem 64 bits e \`${cut}\` recebe um inteiro menor: o endereço chegaria cortado; declare o parâmetro como \`ptr\` ou \`usize\` se C espera um endereço`;
  }
  if (ts.isExpression(node) && !isTagName(node) && entersAsyncIterable(node, checker)) {
    return "um `ReadableStream` só se percorre direto (`for await (const parte of stream)`), não como `AsyncIterable` nem em `yield*`; dê cada parte com `yield` dentro desse laço";
  }
  if (ts.isYieldExpression(node) && node.asteriskToken !== undefined && node.expression !== undefined && mayBeText(node.expression, checker)) {
    return "`yield*` de uma string ainda não é suportado no modo TS Native Strong; escreva `yield* [...texto]`";
  }
  if (ts.isForOfStatement(node) && node.awaitModifier !== undefined && mayBeText(node.expression, checker)) {
    return "`for await` de uma string ainda não é suportado no modo TS Native Strong; escreva `for await (const letra of [...texto])`";
  }
  if (ts.isExpression(node) && !isTagName(node) && entersDisposable(node, checker)) return FREED_BY_SYSTEM;
  if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && /^(Async)?DisposableStack$/.test(node.expression.text) && checker.getSymbolAtLocation(node.expression)?.declarations?.every((one) => one.getSourceFile().isDeclarationFile) === true) {
    return `\`${node.expression.text}\` ainda não é suportado; declare um \`using\` para cada recurso`;
  }
  if (losesOwnSymbol(node, checker)) {
    return "a cópia de um objeto com `[Symbol.iterator]` ou `[Symbol.dispose]` ainda não leva esse método; copie os campos pelo nome e escreva o método no objeto novo";
  }
  const symbol = ts.isExpression(node) ? symbolKey(node) : null;
  if (ts.isExpression(node) && (symbol === DISPOSE_KEY || symbol === ASYNC_DISPOSE_KEY) && !namesOwnDispose(node, checker)) {
    return "`Symbol.dispose` e `Symbol.asyncDispose` só valem em `[Symbol.dispose]() { … }` e em `valor[Symbol.dispose]()`; libere os outros com `using`";
  }
  if (ts.isExpression(node) && symbol !== null && !namesOwnIterator(node, checker)) {
    return "`Symbol.iterator` e `Symbol.asyncIterator` só valem em `[Symbol.iterator]() { … }` e em `valor[Symbol.iterator]()`, com `valor` de um tipo do programa que o declara; percorra os outros com `for...of`";
  }
  if (ts.isAccessor(node) && ts.isObjectLiteralExpression(node.parent)) {
    if (propertyKeyText(node.name, checker) === null) return "chave calculada de um get/set em object literal só com uma constante no modo TS Native Strong";
    if (node.parent.properties.some(ts.isSpreadAssignment)) return "get/set junto de `...` no mesmo object literal ainda não é suportado; faça o objeto com o get/set e espalhe o outro nele com `Object.assign`";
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
