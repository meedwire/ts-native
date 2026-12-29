/**
 * Members the standard library declares and the runtime does not have. TypeScript accepts them, and before this check
 * they read `undefined` (`fn.name`), gave NaN (`fn.length`) or ended the program (`obj.hasOwnProperty(k)`).
 * Strings have their own rule in `native-strong.ts`; Map, Set, Date, RegExp and Promise have their features.
 */
import { functionProperty } from "../parser/function-properties.ts";
import ts from "typescript";
import { ARRAY_METHOD_TO_RUNTIME } from "../features/array/methods.ts";
import { isPartlyOfMatch, MATCH_TYPES } from "../features/regexp/match-members.ts";
import { MATH_CONSTANTS, MATH_RUNTIME_CALLS, OBJECT_STATIC_CALLS, STRING_STATIC_CALLS } from "../parser/lower.ts";

interface Members {
  called: ReadonlySet<string>;
  read: ReadonlySet<string>;
}

const NONE: ReadonlySet<string> = new Set();
const ARRAY: Members = { called: new Set([...Object.keys(ARRAY_METHOD_TO_RUNTIME), "push", "pop", "splice"]), read: new Set(["length"]) };
const FUNCTION: Members = { called: new Set(["call", "apply", "bind"]), read: new Set(["prototype"]) };
/** `from` and `of` are only in the class of bytes (`features/typedarray`). */
const TYPED_ARRAY_CLASS: Members = { called: NONE, read: new Set(["BYTES_PER_ELEMENT", "prototype"]) };
const OTHER_TYPED_ARRAYS = ["Int8Array", "Uint8ClampedArray", "Int16Array", "Uint16Array", "Int32Array", "Uint32Array", "Float32Array", "Float64Array", "BigInt64Array", "BigUint64Array"];
const SUPPORTED = new Map<string, Members>([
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
  // A match is a list of texts, and the runtime keeps these two with it (`features/regexp`).
  ...MATCH_TYPES.map((name): [string, Members] => [name, { called: NONE, read: new Set(["index", "indices"]) }]),
  ["RegExpIndicesArray", { called: NONE, read: NONE }],
  // `xs.entries()` is the array it walks (`features/array`): for `for...of`, spread and `Array.from`.
  ["ArrayIterator", { called: NONE, read: NONE }],
  ...OTHER_TYPED_ARRAYS.map((name): [string, Members] => [`${name}Constructor`, TYPED_ARRAY_CLASS]),
]);
const KNOWN_ONLY = "o nome da própria função (`function f` ou `const f = …`), ou passe esse valor junto com ela";
const INSTEAD = new Map([
  ["Function.name", KNOWN_ONLY],
  ["Function.length", KNOWN_ONLY],
  ["Object.toString", "um template `${valor}`"],
  ...OTHER_TYPED_ARRAYS.flatMap((name): [string, string][] => ["from", "of"].map((made) => [`${name}Constructor.${made}`, `new ${name}(lista)`])),
]);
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

/** Why `symbol`, read from a `receiver` (the value of `from`), does not work, or null. `called`: `receiver.name(...)`. */
export function unsupportedLibMember(program: ts.Program, receiver: ts.Type, symbol: ts.Symbol | undefined, called: boolean, from: ts.Expression | null): string | null {
  const name = symbol?.name;
  if (symbol === undefined || name === undefined) return null;
  if (isPartlyOfMatch(symbol)) return `${name} de uma união em que só uma parte é o resultado de uma RegExp ainda não é suportado no modo TS Native Strong; separe os tipos antes de ler`;
  for (const declaration of symbol.declarations ?? []) {
    if (!program.isSourceFileDefaultLibrary(declaration.getSourceFile())) continue;
    const plain = program.getTypeChecker().getNonNullableType(receiver);
    const owner = plain.symbol?.name === "ArrayIterator" ? "ArrayIterator" : ts.isInterfaceDeclaration(declaration.parent) ? declaration.parent.name.text : "";
    const members = SUPPORTED.get(owner);
    if (members === undefined || members.read.has(name) || (called && members.called.has(name))) continue;
    if (owner === "Object" && called && (name === "toString" || name === "valueOf") && mayBePrimitive(receiver)) continue;
    if (owner === "Object" && called && name === "toString" && plain.symbol?.name === "RegExp") continue;
    if (name === "name" && members === FUNCTION && isClassValue(program.getTypeChecker(), receiver, from)) continue;
    if (members === FUNCTION && from !== null && functionProperty(from, name, program.getTypeChecker()) !== null) continue;
    const refused = REFUSED.get(`${owner}.${name}`);
    if (refused !== undefined) return refused;
    const instead = INSTEAD.get(`${owner}.${name}`), shown = `${owner.replace(/Constructor$/, "")}.${name}`;
    if (members.called.has(name)) return `${shown} só pode ser chamado direto no valor, não lido como função`;
    return `${shown} ainda não é suportado no modo TS Native Strong${instead === undefined ? "" : `; use ${instead}`}`;
  }
  return null;
}
