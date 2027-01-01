/**
 * The global values of the standard library (`Math`, `Promise`, `parseInt`) and what a program can do with each. The list is of what works: a name that
 * TypeScript declares and that is not here is refused with what it is and what to use, so none reaches the emitter as `Unresolved identifier`.
 */
import ts from "typescript";
import { NATIVE_BUILTIN_ERRORS } from "../features/ts/catalog.ts";
import { GLOBAL_FUNCTION_VALUES, TYPED_ARRAY_GLOBALS } from "../parser/lower.ts";

/** What is done with the name: `X(...)`, `new X(...)`, `X.y`, `v instanceof X`, `class C extends X`, or anything else that takes the value. */
type Use = "call" | "new" | "member" | "instanceof" | "extends" | "value";

const uses = (...all: Use[]): ReadonlySet<Use> => new Set(all);
const CLASS = uses("new", "member", "instanceof", "extends", "value");

export const LIBRARY_VALUES: ReadonlyMap<string, ReadonlySet<Use>> = new Map([
  ["NaN", uses("value", "member")],
  ["Infinity", uses("value", "member")],
  ...Object.keys(GLOBAL_FUNCTION_VALUES).map((name) => [name, uses("call", "value", "member")] as const),
  // There are no wrapper objects: `new` has its own message, and `instanceof` is always false.
  ...["String", "Number", "Boolean"].map((name) => [name, uses("call", "new", "value", "member", "instanceof", "extends")] as const),
  ...NATIVE_BUILTIN_ERRORS.map((name) => [name, uses("call", ...CLASS)] as const),
  ...Object.keys(TYPED_ARRAY_GLOBALS).map((name) => [name, CLASS] as const),
  ["RegExp", uses("call", ...CLASS)],
  ["Array", uses("call", "new", "member", "instanceof", "extends")],
  ["Promise", uses("new", "member", "instanceof", "extends")],
  ["Object", uses("member", "instanceof", "extends")],
  ["Function", uses("instanceof", "extends")],
  ["Math", uses("member")],
  // What of it works is in `features/intl/calls.ts`.
  ["Intl", uses("member")],
  // The class of the library: each of these uses asks for the import of the `native:` module in its own rule.
  ["JSON", uses("member")],
  ["Map", uses("call", "new", "instanceof", "extends")],
  ["Set", uses("call", "new", "instanceof", "extends")],
  ["Date", uses("call", "new", "instanceof", "extends", "member")],
  // Refused in `library-forms.ts` and in the rule of `eval`.
  ["BigInt", uses("call", "value", "member")],
  ["eval", uses("call")],
]);

const WEAK = "guarde num `Map` ou `Set` (native:map, native:set) e tire com `delete` quando não precisar mais";
const THREADS = "as threads não dividem memória: mande e receba valores com `background`, `parallel` ou `worker`, de native:threads";
const BIG_LIST = "use `Float64Array` (exato até 2^53) ou duas partes de 32 bits em `Uint32Array`";

/** What to use in place of a name of JavaScript, of the browser or of Node that is not here, by the name or by the name and the use. */
export const INSTEAD_OF: ReadonlyMap<string, string> = new Map([
  ["Intl as value", "chame pelo nome: `new Intl.NumberFormat(\"pt-BR\")`"],
  ["Temporal", "use `Date`, de native:date, e para medir tempo `performance.now()`, de native:performance"],
  ["SharedArrayBuffer", THREADS],
  ["Atomics", THREADS],
  ["Proxy", "escreva uma classe ou um objeto com `get` e `set`"],
  ["Reflect", "use `Object.keys`, `Object.hasOwn`, o operador `in` e `objeto[chave]`"],
  ["WeakMap", WEAK],
  ["WeakSet", WEAK],
  ["WeakRef", "guarde o próprio valor, e tire a referência quando não precisar mais"],
  ["FinalizationRegistry", "libere o recurso com `using` ou `try`/`finally`"],
  ["DisposableStack", "declare um `using` para cada recurso: eles se fecham na ordem inversa"],
  ["AsyncDisposableStack", "declare um `await using` para cada recurso: eles se fecham na ordem inversa"],
  ["escape", "use `encodeURIComponent`"],
  ["unescape", "use `decodeURIComponent`"],
  ["eval", "o programa nativo é montado inteiro na compilação; escreva a função"],
  ["BigInt64Array", BIG_LIST],
  ["BigUint64Array", BIG_LIST],
  ["Float16Array", "use `Float32Array`"],
  ["Iterator", "use uma função geradora (`function*`) e `for...of`"],
  ["Object as call", "um objeto é ele mesmo; não há objeto que embrulhe texto ou número"],
  ["Object as new", "use `{}`"],
  ["Object as value", "para saber se é um objeto simples, compare `Object.getPrototypeOf(x) === Object.prototype`"],
  ["Function as call", "o programa nativo é montado inteiro na compilação; escreva a função"],
  ["Function as new", "o programa nativo é montado inteiro na compilação; escreva a função"],
  ["Function as value", "para saber se é função, `typeof x === \"function\"`"],
  ["Array as value", "para saber se é lista, `Array.isArray(x)`; para fazer uma, `(n) => new Array<T>(n).fill(valor)`"],
  ["Promise as value", "chame `Promise.resolve`, `Promise.all` ou `new Promise(…)` onde precisar"],
  ["Math as value", "chame a função pelo nome: `Math.floor(x)`"],
  ["JSON as value", "chame pelo nome: `JSON.stringify(x)`, de native:json"],
  ["Map as value", "importe a classe: `import { Map } from \"native:map\"`"],
  ["Map as member", "importe a classe: `import { Map } from \"native:map\"`"],
  ["Set as value", "importe a classe: `import { Set } from \"native:set\"`"],
  ["Set as member", "importe a classe: `import { Set } from \"native:set\"`"],
  ["Date as value", "importe a classe: `import { Date } from \"native:date\"`"],
  // Not of the language: the browser's, and Node's.
  ["require", "use `import` no topo do arquivo: `import { join } from \"native:path\"`"],
  ["module", "use `export` no que o arquivo oferece: `export function f() { … }`"],
  ["exports", "use `export` no que o arquivo oferece: `export function f() { … }`"],
  ["__filename", "o programa é um arquivo só; o caminho dele é `process.execPath`, de native:process"],
  ["__dirname", "o programa é um arquivo só; o caminho dele é `process.execPath`, de native:process"],
  ["global", "importe o que precisa do módulo `native:` que o tem"],
  ["globalThis", "importe o que precisa do módulo `native:` que o tem"],
  ["self", "importe o que precisa do módulo `native:` que o tem"],
  ["Crypto", "importe de native:crypto: `import { randomUUID, randomBytes } from \"native:crypto\"`"],
  ["WebAssembly", "o programa já é nativo; para usar código C, `import` do cabeçalho com `c:` ou native:ffi"],
  ["localStorage", "num app, ponha `native-app` nas dependências do package.json, que o dá; num programa de terminal, guarde num arquivo com native:fs"],
  ["sessionStorage", "ponha `native-app` nas dependências do package.json, que o dá, ou guarde numa variável"],
  ["indexedDB", "guarde num arquivo com native:fs"],
  ["XMLHttpRequest", "use `fetch`"],
  ["NodeJS", "para guardar um temporizador use `ReturnType<typeof setTimeout>`"],
  ["Worker", "use `worker` ou `background`, de native:threads"],
  ["SharedWorker", "use `worker` ou `background`, de native:threads"],
  ["MessageChannel", "use `worker`, de native:threads, ou um `EventEmitter`, de native:events"],
  ["BroadcastChannel", "use `worker`, de native:threads, ou um `EventEmitter`, de native:events"],
  ["window", "não há navegador; o que é do sistema vem dos módulos `native:`"],
  ["document", "não há navegador nem DOM num programa nativo"],
  ["navigator", "não há navegador; o sistema e a máquina estão em native:os"],
  ["location", "não há navegador; os argumentos do programa estão em `process.argv`, de native:process"],
  ["history", "não há navegador num programa nativo"],
  ["alert", "não há navegador; escreva com `console.log`, de native:console"],
  ["confirm", "não há navegador; leia `process.stdin`, de native:process"],
  ["prompt", "não há navegador; leia `process.stdin`, de native:process"],
  ["requestAnimationFrame", "não há navegador; use `setTimeout`, de native:timers"],
  ["cancelAnimationFrame", "não há navegador; use `clearTimeout`, de native:timers"],
  ["WritableStream", "use `Writable`, de native:stream"],
  ["TransformStream", "use `Transform`, de native:stream"],
  ["CompressionStream", "não há compressão pronta; use uma biblioteca C com `import` de `c:`"],
  ["DecompressionStream", "não há compressão pronta; use uma biblioteca C com `import` de `c:`"],
]);

const isOfLibrary = (declaration: ts.Declaration): boolean => declaration.getSourceFile().hasNoDefaultLib;
/** Of the top of a file: a member of an interface of the library has the same name as a global sometimes (`Number.NaN`). */
const isGlobal = (declaration: ts.Declaration): boolean => ts.isSourceFile(ts.isVariableDeclaration(declaration) ? declaration.parent.parent.parent : declaration.parent);

function useOf(node: ts.Identifier): Use {
  const { parent } = node;
  if (ts.isCallExpression(parent) && parent.expression === node) return "call";
  if (ts.isNewExpression(parent) && parent.expression === node) return "new";
  if (ts.isPropertyAccessExpression(parent) && parent.expression === node) return "member";
  if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword && parent.right === node) return "instanceof";
  return ts.isExpressionWithTypeArguments(parent) && ts.isHeritageClause(parent.parent) ? "extends" : "value";
}

/** The name is read here: not a type, the name of a member, of a declaration or of an import. */
function isRead(node: ts.Identifier): boolean {
  const { parent } = node;
  if (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent) || ts.isImportClause(parent) || ts.isNamespaceImport(parent) || ts.isQualifiedName(parent) || ts.isPartOfTypeNode(node)) return false;
  if (ts.isPropertyAccessExpression(parent) || ts.isBindingElement(parent) && parent.propertyName === node) return !ts.isBindingElement(parent) && parent.name !== node;
  return ts.isShorthandPropertyAssignment(parent) || !(ts.isDeclarationStatement(parent) || ts.isClassElement(parent) || ts.isObjectLiteralElement(parent) || ts.isVariableDeclaration(parent) || ts.isParameter(parent) || ts.isBindingElement(parent) || ts.isClassExpression(parent) || ts.isFunctionExpression(parent) || ts.isTypeElement(parent) || ts.isEnumMember(parent) || ts.isJsxAttribute(parent)) || parent.name !== node;
}

/** The global value of the library that `node` reads, or null. */
function libraryValue(node: ts.Identifier, checker: ts.TypeChecker): ts.Symbol | null {
  if (!isRead(node)) return null;
  return globalOf(ts.isShorthandPropertyAssignment(node.parent) ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node));
}

/** Only types: a `namespace` that adds an interface to one of the library is one too. */
const isOnlyTypes = (one: ts.Node): boolean => ts.isInterfaceDeclaration(one) || ts.isTypeAliasDeclaration(one)
  || ts.isModuleDeclaration(one) && one.body !== undefined && ts.isModuleBlock(one.body) && one.body.statements.every(isOnlyTypes);

function globalOf(symbol: ts.Symbol | undefined): ts.Symbol | null {
  const declarations = symbol?.declarations?.filter((one) => !isOnlyTypes(one)) ?? [];
  return symbol !== undefined && declarations.length > 0 && declarations.every((one) => isOfLibrary(one) && isGlobal(one)) ? symbol : null;
}

/** `; use …`, or nothing to say. */
export function insteadOf(name: string, use: Use | null): string {
  const said = use === null ? undefined : INSTEAD_OF.get(`${name} as ${use}`);
  const instead = said ?? INSTEAD_OF.get(name) ?? (use === "instanceof" ? "o lado direito é uma classe; para texto, número, função ou símbolo use `typeof`" : undefined);
  return instead === undefined ? "" : `; ${instead}`;
}

const SHOWN: Record<Use, (name: string) => string> = {
  call: (name) => `\`${name}(…)\``,
  new: (name) => `\`new ${name}(…)\``,
  member: (name) => `\`${name}\``,
  instanceof: (name) => `\`instanceof ${name}\``,
  extends: (name) => `Estender \`${name}\``,
  value: (name) => `\`${name}\` como valor`,
};

/** What the `native:` modules have in place of a class of the library: the compiler turns each use into a call of the runtime, and there is no such object. */
const BUILT_IN_PLACE = [["Map", "native:map"], ["Set", "native:set"], ["Date", "native:date"], ["JSON", "native:json"]] as const;

/** `Map` of `native:map` as a value (`const M = Map`) or its `prototype`, and `JSON.stringify` read as a function. */
function builtInPlace(node: ts.Identifier, checker: ts.TypeChecker): string | null {
  const use = useOf(node), { parent } = node, member = ts.isPropertyAccessExpression(parent) && use === "member" ? parent : null;
  const method = node.text === "JSON" && member !== null && !(ts.isCallExpression(member.parent) && member.parent.expression === member) ? member.name.text : null;
  if (!isRead(node) || use !== "value" && method === null && member?.name.text !== "prototype") return null;
  const symbol = ts.isShorthandPropertyAssignment(parent) ? checker.getShorthandAssignmentValueSymbol(parent) : checker.getSymbolAtLocation(node);
  const of = symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(symbol) : undefined;
  const found = BUILT_IN_PLACE.find(([name, module]) => of?.name === name && of.declarations?.some((one) => ts.findAncestor(one, ts.isModuleDeclaration)?.name.text === module) === true);
  if (found === undefined) return null;
  const [name] = found;
  if (method !== null) return `JSON.${method} só pode ser chamado direto, não lido como função; passe uma função que o chame: \`(x) => JSON.${method}(x)\``;
  return `\`${use === "value" ? name : `${name}.prototype`}\` como valor não é suportado no ts-native; ${name === "JSON" ? "chame pelo nome: `JSON.stringify(x)`" : `escreva \`new ${name}(…)\` onde precisar`}`;
}

/** Why this use of a global value of the library does not work, or null. */
export function unsupportedLibraryValue(node: ts.Identifier, checker: ts.TypeChecker): string | null {
  const placed = builtInPlace(node, checker);
  if (placed !== null) return placed;
  const known = LIBRARY_VALUES.get(node.text), use = useOf(node);
  if (known?.has(use) === true || libraryValue(node, checker) === null) return null;
  return `${known === undefined ? `\`${node.text}\`` : SHOWN[use](node.text)} não é suportado no ts-native${insteadOf(node.text, use)}`;
}
