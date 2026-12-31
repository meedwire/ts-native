/**
 * What JavaScript has and ts-native does not, where the program writes it: without a message of its own, the program would hear of it from
 * inside the compiler (`Unresolved identifier`, `Unsupported statement`).
 */
import ts from "typescript";
import { isNativeModuleType } from "../optimizer/native-typed-receiver.ts";
import { arrayMade } from "../parser/array-constructor.ts";
import { namespaceHasValues } from "../parser/namespace.ts";

const isOfLanguage = (declaration: ts.Declaration | undefined): boolean => declaration?.getSourceFile().hasNoDefaultLib === true;

/** The name of the class of the language, or of a `native:` module, that `node` is: its objects are made by the runtime, not by a class. */
function builtinClass(node: ts.Expression, checker: ts.TypeChecker): string | null {
  if (!ts.isIdentifier(node)) return null;
  const type = checker.getTypeAtLocation(node);
  for (const [name, module] of [["Map", "native:map"], ["Set", "native:set"], ["Date", "native:date"]] as const) {
    if (isNativeModuleType(type, [name], module)) return name;
  }
  return isOfLanguage(checker.getSymbolAtLocation(node)?.declarations?.[0]) ? node.text : null;
}

const NOT_EXTENDED: ReadonlySet<string> = new Set(["Array", "Map", "Set", "Date", "RegExp", "Promise", "Function", "Object", "String", "Number", "Boolean"]);
const IMPORTED: ReadonlySet<string> = new Set(["Map", "Set", "Date"]);

/** What is wrong with `node`, or null. */
export function unsupportedSyntax(node: ts.Node, checker: ts.TypeChecker): string | null {
  if (ts.isDebuggerStatement(node)) {
    return "`debugger` não existe num programa nativo; tire a linha, e para parar ali use um ponto de parada do `lldb`";
  }
  if (ts.isModuleDeclaration(node)) {
    return namespaceHasValues(node) && ts.isSourceFile(node.parent)
      ? `\`namespace\` com valores não é suportado no modo TS Native Strong; ponha o que há em \`${node.name.text}\` num arquivo e use \`import * as ${node.name.text} from "./arquivo.ts"\``
      : null;
  }
  if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
    return "`import()` carrega um módulo com o programa rodando, e o programa nativo é montado inteiro na compilação; use `import` no topo do arquivo";
  }
  if (ts.isIdentifier(node) && node.text === "arguments" && ts.isExpression(node)) {
    const symbol = checker.getSymbolAtLocation(node);
    if (symbol !== undefined && symbol.declarations === undefined) return "`arguments` não é suportado no modo TS Native Strong; declare um parâmetro rest: `(...valores: number[])`";
  }
  if (ts.isHeritageClause(node) && node.token === ts.SyntaxKind.ExtendsKeyword && ts.isClassLike(node.parent)) {
    const base = node.types[0]?.expression, name = base === undefined ? null : builtinClass(base, checker);
    if (name !== null && NOT_EXTENDED.has(name)) return `uma classe não pode estender \`${name}\` no modo TS Native Strong; guarde o valor num campo da classe e chame os métodos dele`;
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword && ts.isIdentifier(node.right) && IMPORTED.has(node.right.text) &&
    isOfLanguage(checker.getSymbolAtLocation(node.right)?.declarations?.[0])) {
    const name = node.right.text;
    return `instanceof ${name} exige import explícito de native:${name.toLowerCase()} (ex.: import { ${name} } from "native:${name.toLowerCase()}")`;
  }
  if (ts.isExpressionWithTypeArguments(node) && !ts.isHeritageClause(node.parent)) {
    const made = node.getText();
    return `\`${made}\`, uma função genérica com o tipo já escolhido, não é um valor no ts-native; use uma arrow que a chame: \`(x) => ${made}(x)\``;
  }
  if (arrayMade(node, checker)?.kind === "holes") {
    return "`new Array(n)` faz uma lista com posições vazias, que são `undefined` com o tipo dizendo outra coisa; use `new Array<T>(n).fill(valor)`, `Array.from({ length: n }, () => valor)` ou `[]` e `push`";
  }
  return null;
}
