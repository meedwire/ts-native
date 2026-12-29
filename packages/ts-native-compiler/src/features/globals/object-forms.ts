/**
 * The forms of `Object.create`, `getPrototypeOf`, `setPrototypeOf` and `defineProperty` that the types prove. An object of ts-native has the shape and
 * the class it was made with, so what would change them, or make a property that the type does not say, is refused with what to write instead.
 */
import ts from "typescript";

const IN = "não é suportado no ts-native";

function bare(node: ts.Expression): ts.Expression {
  while (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)) node = node.expression;
  return node;
}

/** `Object`, the one of the language. */
function isObject(node: ts.Expression, checker: ts.TypeChecker): boolean {
  return ts.isIdentifier(node) && node.text === "Object" && checker.getSymbolAtLocation(node)?.declarations?.every((one) => one.getSourceFile().isDeclarationFile) === true;
}

/** `Object.prototype` as a value: compared, or given to `setPrototypeOf`. */
export function isObjectPrototypeValue(node: ts.Node, checker: ts.TypeChecker): boolean {
  if (!ts.isPropertyAccessExpression(node) || node.name.text !== "prototype" || !isObject(node.expression, checker)) return false;
  const { parent } = node;
  if (ts.isBinaryExpression(parent)) {
    return [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken].includes(parent.operatorToken.kind);
  }
  return ts.isCallExpression(parent) && parent.arguments[1] === node && ts.isPropertyAccessExpression(parent.expression) && parent.expression.name.text === "setPrototypeOf";
}

/** The class of `C.prototype`, or null. */
function classOfPrototype(node: ts.Expression, checker: ts.TypeChecker): ts.Symbol | null {
  if (!ts.isPropertyAccessExpression(node) || node.name.text !== "prototype") return null;
  const symbol = checker.getTypeAtLocation(node.expression).getSymbol();
  return symbol !== undefined && (symbol.flags & ts.SymbolFlags.Class) !== 0 ? symbol : null;
}

const isClass = (type: ts.Type): boolean => ((type.getSymbol()?.flags ?? 0) & ts.SymbolFlags.Class) !== 0;

/** An object with only the properties of its type: no class, list, function nor object of the library. */
function isPlain(type: ts.Type, checker: ts.TypeChecker): boolean {
  if (type.isUnion()) return type.types.every((part) => isPlain(part, checker));
  if ((type.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)) === 0 || isClass(type)) return false;
  const symbol = type.getSymbol(), ofLibrary = symbol?.valueDeclaration?.getSourceFile().isDeclarationFile === true;
  return !ofLibrary && !checker.isArrayLikeType(type) && type.getCallSignatures().length === 0 && type.getConstructSignatures().length === 0;
}

export function mayBeInstance(type: ts.Type): boolean {
  return type.isUnion() ? type.types.every(isClass) : isClass(type);
}

/** `Object.create(...)`: why not, or null for the dictionary without a prototype. */
export function refusedCreate(node: ts.CallExpression, checker: ts.TypeChecker): string | null {
  const [prototype] = node.arguments;
  if (prototype === undefined) return null;
  if (node.arguments.length !== 1 || bare(prototype).kind !== ts.SyntaxKind.NullKeyword) {
    return `Object.create só aceita \`null\`: um objeto que herda de outro em execução ${IN}, porque o tipo não diz de onde vem cada propriedade; use \`class … extends\`, ou copie com { ...base }`;
  }
  const type = checker.getTypeAtLocation(node), missing = checker.getPropertiesOfType(type).find((one) => (one.flags & ts.SymbolFlags.Optional) === 0);
  if (missing !== undefined) return `Object.create(null) é um objeto vazio, e o tipo \`${checker.typeToString(type)}\` exige \`${missing.name}\`; escreva o objeto com as propriedades`;
  return null;
}

export function refusedGetPrototype(node: ts.CallExpression, checker: ts.TypeChecker): string | null {
  const [value] = node.arguments;
  if (value === undefined || classOfPrototype(bare(value), checker) === null) return null;
  return `Object.getPrototypeOf do \`prototype\` de uma classe ${IN}; escreva a classe mãe pelo nome`;
}

export type SetPrototype = "same" | "asked";

/** `Object.setPrototypeOf(value, prototype)`: "same", nothing to do; "asked", the runtime looks; or why not. */
export function readSetPrototype(node: ts.CallExpression, checker: ts.TypeChecker): { form: SetPrototype } | string {
  const [value, given] = node.arguments;
  if (value === undefined || given === undefined) return { form: "asked" };
  const target = bare(value), prototype = bare(given), type = checker.getTypeAtLocation(value);
  if (ts.isPropertyAccessExpression(prototype) && prototype.name.text === "prototype" && ts.isMetaProperty(prototype.expression) && target.kind === ts.SyntaxKind.ThisKeyword) return { form: "same" };
  if ((prototype.kind === ts.SyntaxKind.NullKeyword || isObjectPrototypeValue(prototype, checker)) && isPlain(type, checker)) return { form: "asked" };
  const wanted = classOfPrototype(prototype, checker);
  if (wanted !== null && (checker.getBaseConstraintOfType(type) ?? type).getSymbol() === wanted) return { form: "asked" };
  return `Object.setPrototypeOf que muda a classe de um objeto já criado ${IN}, porque o tipo dele deixaria de ser verdade; use \`class … extends\`, ou crie outro objeto. Valem \`null\` e \`Object.prototype\` num objeto comum, e a própria classe: \`Object.setPrototypeOf(this, new.target.prototype)\``;
}

const ATTRIBUTES = ["writable", "enumerable", "configurable"];

/** `Object.defineProperty(holder, "key", { value })`: a write in a property that the type has; or why not. */
export function readDefineProperty(node: ts.CallExpression, checker: ts.TypeChecker): { holder: ts.Expression; key: string; value: ts.Expression } | string {
  const [holder, name, given] = node.arguments;
  const what = "Object.defineProperty";
  if (holder === undefined || name === undefined || given === undefined || node.arguments.some(ts.isSpreadElement)) return `${what} precisa dos três argumentos escritos na chamada`;
  const key = bare(name), descriptor = bare(given);
  if (!ts.isStringLiteralLike(key)) return `${what} com uma chave que só se sabe em execução ${IN}; escreva o nome da propriedade`;
  if (!ts.isObjectLiteralExpression(descriptor)) return `${what} precisa do descritor escrito na chamada: { value: … }`;
  let value: ts.Expression | undefined, attributes = 0;
  for (const property of descriptor.properties) {
    const label = property.name !== undefined && (ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name)) ? property.name.text : "…";
    if (label === "get" || label === "set") return `${what} com \`${label}\` ${IN}: o tipo do objeto não diria que a leitura chama uma função; escreva \`${label} ${key.text}()\` no objeto ou na classe`;
    const written = ts.isPropertyAssignment(property) ? property.initializer : ts.isShorthandPropertyAssignment(property) ? property.name : undefined;
    if (label === "value" && written !== undefined) value = written;
    else if (ATTRIBUTES.includes(label) && written !== undefined) {
      if (written.kind !== ts.SyntaxKind.TrueKeyword) return `${what} com \`${label}\` diferente de \`true\` ${IN}: toda propriedade se escreve, se lista e se apaga conforme o tipo; use \`readonly\` no tipo, \`Object.freeze\` ou um campo \`#privado\``;
      attributes += 1;
    } else return `${what}: \`${label}\` ${IN} num descritor; há \`value\`, \`writable\`, \`enumerable\` e \`configurable\``;
  }
  if (value === undefined) return `${what} sem \`value\` ${IN}: não há atributos de propriedade para mudar`;
  const type = checker.getTypeAtLocation(holder);
  if (type.isUnion() || (type.flags & ts.TypeFlags.Object) === 0 || checker.isArrayLikeType(type) || type.getCallSignatures().length > 0 || type.getConstructSignatures().length > 0) {
    return `${what} só vale num objeto de tipo conhecido, com a propriedade \`${key.text}\` declarada`;
  }
  const property = checker.getPropertyOfType(type, key.text), indexed = checker.getIndexInfoOfType(type, ts.IndexKind.String);
  if (property === undefined && indexed === undefined) return `${what} de \`${key.text}\`, que o tipo \`${checker.typeToString(type)}\` não tem, ${IN}: a propriedade existiria sem que o tipo dissesse; declare \`${key.text}\` no tipo`;
  const flags = property?.flags ?? 0, place = property?.valueDeclaration ?? property?.declarations?.[0];
  if ((flags & (ts.SymbolFlags.Accessor | ts.SymbolFlags.Method)) !== 0) return `${what} de \`${key.text}\`, que é um método, um \`get\` ou um \`set\`, ${IN}`;
  if (property === undefined ? indexed!.isReadonly : place !== undefined && (ts.getCombinedModifierFlags(place) & ts.ModifierFlags.Readonly) !== 0) {
    return `${what} de \`${key.text}\`, que é \`readonly\`, ${IN}: quem lê conta com o valor não mudar`;
  }
  if (attributes < 3 && (property === undefined || (flags & ts.SymbolFlags.Optional) !== 0)) {
    return `${what} de \`${key.text}\`, que pode ainda não existir, precisa de \`writable: true, enumerable: true, configurable: true\`: sem eles o JavaScript faria uma propriedade escondida e fixa, que ${IN}. Ou escreva \`objeto.${key.text} = valor\``;
  }
  const wanted = property === undefined ? indexed!.type : checker.getTypeOfSymbolAtLocation(property, node), actual = checker.getTypeAtLocation(value);
  if (!checker.isTypeAssignableTo(actual, wanted)) return `${what}: o valor é \`${checker.typeToString(actual)}\`, e \`${key.text}\` é \`${checker.typeToString(wanted)}\``;
  return { holder, key: key.text, value };
}
