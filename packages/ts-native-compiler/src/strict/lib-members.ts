/**
 * Members the standard library declares and the runtime does not have. TypeScript accepts them, and before this check
 * they read `undefined` (`fn.name`), gave NaN (`fn.length`) or ended the program (`obj.hasOwnProperty(k)`).
 * The table says what works: a member of a class of the library that is not in it is refused, and so is every member of a class that has no line here.
 * Strings have their own rule in `native-strong.ts`; Map, Set and Date come from their `native:` modules, which declare what they have.
 */
import { functionProperty } from "../parser/function-properties.ts";
import ts from "typescript";
import { ARRAY_METHOD_TO_RUNTIME } from "../features/array/methods.ts";
import { INTL_MEMBERS } from "../features/intl/calls.ts";
import { isPartlyOfMatch, MATCH_TYPES } from "../features/regexp/match-members.ts";
import {
  MATH_CONSTANTS, MATH_RUNTIME_CALLS, NUMBER_CONSTANT_GLOBALS, NUMBER_CONSTANTS, NUMBER_STATIC_CALLS, OBJECT_STATIC_CALLS, PROMISE_METHOD_CALLS, PROMISE_STATIC_CALLS, STRING_STATIC_CALLS,
  TYPED_ARRAY_GLOBALS,
} from "../parser/lower.ts";
import { symbolKey } from "../parser/property-key.ts";
import { INSTEAD_OF, insteadOf, LIBRARY_VALUES } from "./library-values.ts";

interface Members {
  called: ReadonlySet<string>;
  read: ReadonlySet<string>;
}

const NONE: ReadonlySet<string> = new Set();
const ARRAY: Members = { called: new Set([...Object.keys(ARRAY_METHOD_TO_RUNTIME), "push", "pop", "splice"]), read: new Set(["length"]) };
const FUNCTION: Members = { called: new Set(["call", "apply", "bind"]), read: new Set(["prototype"]) };
const VIEW = ["buffer", "byteLength", "byteOffset"];
/** The methods of the runtime's classes (`features/typedarray/runtime`), which `library.test.ts` compares with this. */
const TYPED_ARRAY: Members = {
  called: new Set([
    "at", "fill", "set", "subarray", "slice", "copyWithin", "indexOf", "lastIndexOf", "includes", "join", "toString", "reverse", "forEach", "map", "filter", "reduce", "every", "some",
    "find", "findIndex", "sort", "keys", "values",
  ]),
  read: new Set(["length", "BYTES_PER_ELEMENT", ...VIEW]),
};
const DATA_VIEW: Members = {
  called: new Set(["get", "set"].flatMap((way) => ["Int8", "Uint8", "Int16", "Uint16", "Int32", "Uint32", "Float32", "Float64"].map((kind) => way + kind))),
  read: new Set(VIEW),
};
/** `from` and `of` are only in the class of bytes (`features/typedarray`). */
const TYPED_ARRAY_CLASS: Members = { called: NONE, read: new Set(["BYTES_PER_ELEMENT", "prototype"]) };
const TYPED_ARRAYS = Object.keys(TYPED_ARRAY_GLOBALS).filter((name) => name.endsWith("Array"));
const OTHER_TYPED_ARRAYS = TYPED_ARRAYS.filter((name) => name !== "Uint8Array");
const WALK: Members = { called: new Set(["next", "return", "throw"]), read: NONE };
/** What walks a value of the language: the runtime has the list, not the object. */
const WALKERS: ReadonlySet<string> = new Set(["ArrayIterator", "StringIterator", "RegExpStringIterator", "MapIterator", "SetIterator"]);
export const SUPPORTED: ReadonlyMap<string, Members> = new Map<string, Members>([
  ["Array", ARRAY],
  ["ReadonlyArray", ARRAY],
  ["Number", { called: new Set(["toString", "toFixed", "toExponential", "toPrecision", "toLocaleString", "valueOf"]), read: NONE }],
  ["Boolean", { called: new Set(["valueOf"]), read: NONE }],
  ["Function", FUNCTION],
  ["CallableFunction", FUNCTION],
  ["NewableFunction", FUNCTION],
  ["Object", { called: new Set(["hasOwnProperty"]), read: new Set(["constructor"]) }],
  ["ObjectConstructor", { called: new Set(Object.keys(OBJECT_STATIC_CALLS)), read: NONE }],
  ["StringConstructor", { called: new Set(Object.keys(STRING_STATIC_CALLS)), read: NONE }],
  // Four of them are written in place by the emitter.
  ["Math", { called: new Set([...Object.keys(MATH_RUNTIME_CALLS), "floor", "ceil", "max", "min"]), read: new Set(Object.keys(MATH_CONSTANTS)) }],
  // A match is a list of texts, and the runtime keeps these with it (`features/regexp`).
  ...MATCH_TYPES.map((name): [string, Members] => [name, { called: NONE, read: new Set(["index", "indices", "groups"]) }]),
  ["RegExpIndicesArray", { called: NONE, read: NONE }],
  // `xs.entries()` is the array it walks (`features/array`): for `for...of`, spread and `Array.from`.
  ...[...WALKERS].map((name): [string, Members] => [name, { called: NONE, read: NONE }]),
  ...["Iterator", "AsyncIterator", "Generator", "AsyncGenerator"].map((name): [string, Members] => [name, WALK]),
  ...TYPED_ARRAYS.map((name): [string, Members] => [name, TYPED_ARRAY]),
  ...OTHER_TYPED_ARRAYS.map((name): [string, Members] => [`${name}Constructor`, TYPED_ARRAY_CLASS]),
  ["Uint8ArrayConstructor", { called: new Set(["from", "of"]), read: TYPED_ARRAY_CLASS.read }],
  // `bytes.buffer` has the two types, and is always the first: `new SharedArrayBuffer` is refused.
  ...["ArrayBuffer", "SharedArrayBuffer"].map((name): [string, Members] => [name, { called: new Set(["slice"]), read: new Set(["byteLength"]) }]),
  ["ArrayBufferConstructor", { called: new Set(["isView"]), read: NONE }],
  ["DataView", DATA_VIEW],
  ["ArrayConstructor", { called: new Set(["isArray", "from", "of"]), read: NONE }],
  ["NumberConstructor", { called: new Set(Object.keys(NUMBER_STATIC_CALLS)), read: new Set([...Object.keys(NUMBER_CONSTANTS), ...Object.keys(NUMBER_CONSTANT_GLOBALS)]) }],
  ["Promise", { called: new Set(Object.keys(PROMISE_METHOD_CALLS)), read: NONE }],
  ["PromiseConstructor", { called: new Set(Object.keys(PROMISE_STATIC_CALLS)), read: NONE }],
  ["RegExp", { called: new Set(["exec", "test"]), read: new Set(["source", "flags", "global", "ignoreCase", "multiline", "dotAll", "sticky", "unicode", "hasIndices", "lastIndex"]) }],
  ["Symbol", { called: new Set(["toString"]), read: new Set(["description"]) }],
  ["SymbolConstructor", { called: new Set(["for", "keyFor"]), read: NONE }],
  ["Error", { called: NONE, read: new Set(["name", "message", "stack", "cause"]) }],
  ["AggregateError", { called: NONE, read: new Set(["errors"]) }],
  ["SuppressedError", { called: NONE, read: new Set(["error", "suppressed"]) }],
  ...INTL_MEMBERS,
  // `native:json` declares its own, and asks for the import.
  ["JSON", { called: new Set(["parse", "stringify"]), read: NONE }],
]);
/** Classes with a rule of their own, which says what to import. */
const OWN_RULE: ReadonlySet<string> = new Set(["String", "Map", "ReadonlyMap", "Set", "ReadonlySet", "Date", "DateConstructor", "BigInt", "BigIntConstructor"]);
const KNOWN_ONLY = "o nome da própria função (`function f` ou `const f = …`), ou passe esse valor junto com ela";
export const INSTEAD: ReadonlyMap<string, string> = new Map([
  ["Function.name", KNOWN_ONLY],
  ["Function.length", KNOWN_ONLY],
  ["Object.toString", "um template `${valor}`"],
  ...OTHER_TYPED_ARRAYS.flatMap((name): [string, string][] => ["from", "of"].map((made) => [`${name}Constructor.${made}`, `new ${name}(lista)`])),
  ...TYPED_ARRAYS.flatMap((name): [string, string][] => [
    ["entries", "`for (let i = 0; i < lista.length; i++)`"], ["reduceRight", "um `for` de trás para a frente"], ["findLast", "um `for` de trás para a frente"],
    ["findLastIndex", "um `for` de trás para a frente"], ["toReversed", "`lista.slice().reverse()`"], ["toSorted", "`lista.slice().sort()`"], ["with", "`lista.slice()` e escreva na cópia"],
    ["toLocaleString", "`lista.join(\", \")`"], ["valueOf", "a própria lista"],
  ].map(([member, instead]) => [`${name}.${member}`, instead!])),
  ["Array.toLocaleString", "`lista.map((n) => n.toLocaleString(\"pt-BR\")).join(\", \")`"],
  ["Object.valueOf", "o próprio valor"], ["Symbol.valueOf", "o próprio valor"],
  ["Function.caller", "um parâmetro que diga quem chama"], ["Function.arguments", "um parâmetro rest: `(...valores: number[])`"], ["Function.toString", "um texto escrito no programa"],
  ["Object.toLocaleString", "um template `${valor}`"],
  ["Object.isPrototypeOf", "`x instanceof Classe`"],
  ["Object.propertyIsEnumerable", "`Object.hasOwn(objeto, chave)`"],
  ["ObjectConstructor.getOwnPropertyNames", "`Object.keys(objeto)`"],
  ["ObjectConstructor.getOwnPropertyDescriptor", "`Object.hasOwn(objeto, chave)` e `objeto[chave]`"],
  ["ObjectConstructor.getOwnPropertyDescriptors", "`Object.entries(objeto)`"],
  ["ObjectConstructor.getOwnPropertySymbols", "chaves de texto e `Object.keys(objeto)`"],
  ["ObjectConstructor.defineProperties", "uma atribuição para cada campo"],
  ["ObjectConstructor.seal", "`Object.freeze(objeto)`, ou o tipo, que já não deixa criar campo"],
  ["ObjectConstructor.isSealed", "o tipo `Readonly<T>`"],
  ["ObjectConstructor.preventExtensions", "`Object.freeze(objeto)`, ou o tipo, que já não deixa criar campo"],
  ["ObjectConstructor.isExtensible", "o tipo `Readonly<T>`"],
  ["ObjectConstructor.isFrozen", "o tipo `Readonly<T>`"],
  ["DateTimeFormat.resolvedOptions", "as opções que você escreveu na chamada"],
  ["DateTimeFormat.formatRange", "dois `format` com um travessão no meio"], ["DateTimeFormat.formatRangeToParts", "dois `formatToParts`"],
  ["NumberFormat.resolvedOptions", "as opções que você escreveu na chamada"],
  ["NumberFormat.formatRange", "dois `format` com um travessão no meio"], ["NumberFormat.formatRangeToParts", "dois `formatToParts`"],
  ["NumberFormatConstructor.supportedLocalesOf", "a lista de idiomas do seu programa: outro é erro de compilação"],
  ["ArrayConstructor.fromAsync", "`for await` e `push`"],
  ["ErrorConstructor.captureStackTrace", "`erro.stack`, que `new Error(…)` já preenche"],
  ["RegExpConstructor.escape", "`texto.replace(/[.*+?^${}()|[\\]\\\\]/g, \"\\\\$&\")`"],
  ["Math.sumPrecise", "`lista.reduce((soma, n) => soma + n, 0)`"], ["Math.f16round", "`Math.fround(x)`"],
  // `Set` has them; TypeScript only gives them to the read-only one in a newer library.
  ...[
    ["union", "`new Set<T>([...a, ...b])`"], ["intersection", "`new Set<T>([...a].filter((x) => b.has(x)))`"], ["difference", "`new Set<T>([...a].filter((x) => !b.has(x)))`"],
    ["symmetricDifference", "`filter` e `has` nos dois sentidos"], ["isSubsetOf", "`[...a].every((x) => b.has(x))`"], ["isSupersetOf", "`[...b].every((x) => a.has(x))`"],
    ["isDisjointFrom", "`![...a].some((x) => b.has(x))`"],
  ].map(([member, instead]): [string, string] => [`ReadonlySet.${member}`, instead!]),
  ["RegExpIndicesArray.groups", "`m.indices[n]`, com o número do grupo"],
  ["Crypto.subtle", "`createHash`, `createHmac` e `createCipheriv`, de native:crypto"],
  ["RegExp.compile", "`new RegExp(padrão, opções)`"],
  ["DataView.getBigInt64", "`getInt32` na parte alta e `getUint32` na baixa"], ["DataView.getBigUint64", "`getUint32` em cada metade"],
  ["DataView.setBigInt64", "`setInt32` na parte alta e `setUint32` na baixa"], ["DataView.setBigUint64", "`setUint32` em cada metade"],
  ["ArrayIterator.next", "`for...of` ou `[...lista]`"], ["StringIterator.next", "`for...of` ou `[...texto]`"], ["RegExpStringIterator.next", "`for...of` ou `[...texto.matchAll(regex)]`"],
  ["RegExpExecArray.input", "o texto que você deu a `exec`"], ["RegExpMatchArray.input", "o texto em que chamou `match`"],
]);
/** What to use in place of the members of a class that have the same answer. */
export function memberInsteadOf(owner: string, name: string): string {
  const own = INSTEAD.get(`${owner}.${name}`);
  if (own !== undefined) return own;
  if (name === "prototype") return "`x instanceof Classe`, e o método chamado no valor";
  if (owner === "RegExpConstructor") return "o resultado de `exec`: `m[0]`, `m[1]`";
  if (owner === "SymbolConstructor") return "um método com nome";
  return "uma função sua que faça essa conta";
}
/** Members with a reason of their own, said whole. */
const REFUSED = new Map([
  ["ObjectConstructor.prototype", "Object.prototype só pode ser comparado (`Object.getPrototypeOf(x) === Object.prototype`) ou usado em Object.prototype.hasOwnProperty.call(objeto, chave); guardar ou mudar não é suportado no ts-native"],
  ["StringConstructor.raw", "String.raw só existe como marca de um template (String.raw`C:\\pasta`); como função ou como valor não é suportado no ts-native"],
]);
const PRIMITIVE = ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike | ts.TypeFlags.BigIntLike;

/** Some value of the type is a primitive: the lowering writes its `toString`/`valueOf` in place. */
function mayBePrimitive(type: ts.Type): boolean {
  return type.isUnion() ? type.types.some(mayBePrimitive) : (type.flags & PRIMITIVE) !== 0;
}

/** A class: written as one, or the `constructor` of an instance of a class or of an error. Its name is kept. */
function isClassValue(checker: ts.TypeChecker, type: ts.Type, from: ts.Expression | null): boolean {
  if (checker.getSignaturesOfType(type, ts.SignatureKind.Construct).length > 0) return true;
  if (from === null || !ts.isPropertyAccessExpression(from) || from.name.text !== "constructor") return false;
  const owner = checker.getTypeAtLocation(from.expression), base = checker.getBaseConstraintOfType(owner) ?? owner;
  return base.isClass() || (base.symbol?.flags & ts.SymbolFlags.Class) !== 0 || checker.getPropertyOfType(base, "message") !== undefined;
}

/** The class of the library that a member belongs to: the one that declares it, or the walker it was read from, which inherits it. */
function ownerOf(declaration: ts.Declaration, receiver: ts.Type): string {
  const walker = receiver.symbol?.name;
  if (walker !== undefined && WALKERS.has(walker)) return walker;
  return ts.isInterfaceDeclaration(declaration.parent) ? declaration.parent.name.text : "";
}

/**
 * What works of a class of the library; null when the table does not rule it: the shape of an object that the program makes or receives (`IteratorResult`,
 * `ArrayLike`) has no value of its name in the language, and a class with one that is not in the table has nothing that works.
 */
function membersOf(owner: string, checker: ts.TypeChecker): Members | null {
  const known = SUPPORTED.get(owner);
  if (known !== undefined) return known;
  if (OWN_RULE.has(owner)) return null;
  const isClass = owner.endsWith("Constructor") || checker.resolveName(owner, undefined, ts.SymbolFlags.Value, false)?.declarations?.some((one) => one.getSourceFile().hasNoDefaultLib) === true;
  return isClass ? { called: NONE, read: NONE } : null;
}

/** Why `symbol`, read from a `receiver` (the value of `from`), does not work, or null. `called`: `receiver.name(...)`. */
export function unsupportedLibMember(program: ts.Program, receiver: ts.Type, symbol: ts.Symbol | undefined, called: boolean, from: ts.Expression | null): string | null {
  const name = symbol?.name;
  if (symbol === undefined || name === undefined) return null;
  if (isPartlyOfMatch(symbol)) return `${name} de uma união em que só uma parte é o resultado de uma RegExp ainda não é suportado no modo TS Native Strong; separe os tipos antes de ler`;
  const checker = program.getTypeChecker();
  for (const declaration of symbol.declarations ?? []) {
    if (!program.isSourceFileDefaultLibrary(declaration.getSourceFile())) continue;
    const plain = checker.getNonNullableType(receiver), owner = ownerOf(declaration, plain), members = membersOf(owner, checker);
    if (members === null || members.read.has(name) || (called && members.called.has(name))) continue;
    if (owner === "Object" && called && (name === "toString" || name === "valueOf") && mayBePrimitive(receiver)) continue;
    if (owner === "Object" && called && name === "toString" && plain.symbol?.name === "RegExp") continue;
    if (name === "name" && members === FUNCTION && isClassValue(checker, receiver, from)) continue;
    // The class itself is refused where it is named: `library-values.ts`.
    if (from !== null && ts.isIdentifier(from) && INSTEAD_OF.has(from.text) && !LIBRARY_VALUES.has(from.text)) continue;
    if (members === FUNCTION && from !== null && functionProperty(from, name, checker) !== null) continue;
    // `Symbol.iterator`: `unfaithful-syntax.ts` says where it is taken.
    if (owner === "SymbolConstructor" && from !== null && ts.isPropertyAccessExpression(from.parent) && symbolKey(from.parent) !== null) continue;
    const refused = REFUSED.get(`${owner}.${name}`);
    if (refused !== undefined) return refused;
    const plainOwner = owner.replace(/Constructor$/, ""), shown = `${plainOwner}.${name}`;
    if (INSTEAD_OF.has(plainOwner) && !LIBRARY_VALUES.has(plainOwner)) return `\`${plainOwner}\` não é suportado no ts-native${insteadOf(plainOwner, null)}`;
    if (members.called.has(name)) return `${shown} só pode ser chamado direto no valor, não lido como função; passe uma função que o chame: \`(x) => ${owner.endsWith("Constructor") || owner === "Math" || owner === "JSON" ? `${shown}(x)` : `x.${name}(…)`}\``;
    return `${shown} ainda não é suportado no modo TS Native Strong; use ${memberInsteadOf(owner, name)}`;
  }
  return null;
}
