/**
 * The values that JavaScript gives methods to and that keep none of them here: a Date, a Map, a list, a text. How each one is told at run time, and what a
 * call of one of its methods is. The calls come from the pass of each type, so there is one list of methods.
 */
import ts from "typescript";
import type { IRNode } from "../../ir/nodes.ts";
import { NUMBER_METHOD_CALLS, PROMISE_METHOD_CALLS, typeIsLibPromise } from "../../parser/lower.ts";
import { typeIs } from "../../parser/type-is.ts";
import { typeIsString } from "../../parser/string-iterable.ts";
import { isNativeModuleType } from "../../optimizer/native-typed-receiver.ts";
import { ARRAY_METHOD_TO_INTRINSIC, arrayMethodCall, isArrayLikeType } from "../array/resolve-pass.ts";
import { ARRAY_METHOD_TO_RUNTIME } from "../array/methods.ts";
import { DATE_METHOD_TO_INTRINSIC, dateMethodCall } from "../date/resolve-pass.ts";
import { MAP_METHOD_TO_INTRINSIC, mapMethodCall } from "../map/resolve-pass.ts";
import { SET_METHOD_TO_INTRINSIC, setMethodCall } from "../set/resolve-pass.ts";
import { STRING_METHOD_TO_INTRINSIC, stringMethodCall } from "../string/resolve-pass.ts";
import { NATIVE_TS_ARRAY_INTRINSICS, NATIVE_TS_ASYNC_INTRINSICS, NATIVE_TS_MAP_INTRINSICS, NATIVE_TS_SET_INTRINSICS } from "../ts/catalog.ts";

export type BuiltinId = "date" | "map" | "mapiter" | "set" | "setiter" | "promise" | "array" | "string" | "number" | "any";

export interface Builtin {
  readonly id: BuiltinId;
  /** Its methods that a call may reach. */
  readonly methods: ReadonlySet<string>;
  /** Every member that it has for the checker, but for the ones of any object: a type that asks for another one does not take it. */
  readonly members: ReadonlySet<string>;
  /** How many arguments a method cannot do without: a type that gives it fewer does not take the value. */
  readonly needs?: Readonly<Record<string, number>>;
  /** The most arguments that a call with `...list` reads of the list. */
  readonly spread: number;
  /** What `method` gives is an iterator of its own, and this is it as a list: what is declared `Iterable` is walked by index. */
  listed?(iterator: IRNode): IRNode;
  /** The type is the one of these values, and nothing else. */
  isType(type: ts.Type, checker: ts.TypeChecker): boolean;
  /** Whether `value` is one, at run time. */
  test(value: IRNode): IRNode;
  call(method: string, value: IRNode, args: IRNode[]): IRNode | null;
  /** The same, with every argument in one list. */
  callList?(method: string, value: IRNode, list: IRNode): IRNode | null;
}

/** The members of any object. */
export const OBJECT_MEMBERS: ReadonlySet<string> = new Set([
  "toString", "valueOf", "toLocaleString", "constructor", "hasOwnProperty", "isPrototypeOf", "propertyIsEnumerable",
]);

const called = (name: string, args: IRNode[]): IRNode => ({ kind: "Call", callee: { kind: "Identifier", name }, args });
const typed = (value: IRNode, name: string): IRNode =>
  ({ kind: "Binary", op: "strictEq", left: { kind: "Unary", op: "typeof", operand: value }, right: { kind: "StringLiteral", value: name } });
const fromTable = (table: Record<string, string>) => (method: string, value: IRNode, args: IRNode[]): IRNode | null => {
  const name = Object.hasOwn(table, method) ? table[method] : undefined;
  return name === undefined ? null : called(name, [value, ...args]);
};
const keys = (...tables: readonly Record<string, string>[]): string[] => tables.flatMap((table) => Object.keys(table));
const added = (left: IRNode, right: IRNode): IRNode => ({ kind: "Binary", op: "add", left, right });

const nativeClass = (name: string, module: string) => (type: ts.Type): boolean => isNativeModuleType(type, [name], module);

/** `next()` of `keys()`, `values()` and `entries()`. */
function iterator(id: "mapiter" | "setiter", name: string, module: string, test: string, next: string): Builtin {
  const methods = new Set(["next"]);
  return {
    id, methods, spread: 0, members: new Set(["next", "@@iterator", "@@toStringTag"]), isType: nativeClass(name, module),
    test: (value) => called(test, [value]), call: (method, value) => method === "next" ? called(next, [value]) : null,
  };
}

/** In the order in which a value is asked what it is. `any` is last: it takes what is left. */
export const BUILTINS: readonly Builtin[] = [
  {
    id: "date", spread: 4, methods: new Set(keys(DATE_METHOD_TO_INTRINSIC)), members: new Set([...keys(DATE_METHOD_TO_INTRINSIC), "@@toPrimitive"]),
    isType: nativeClass("Date", "native:date"), test: (value) => called("__ntsc_date_is_date", [value]),
    call: (method, value, args) => dateMethodCall(method, value, args, undefined),
  },
  {
    id: "map", spread: 2, listed: (iterator) => called(NATIVE_TS_MAP_INTRINSICS.toArray, [iterator]), methods: new Set(keys(MAP_METHOD_TO_INTRINSIC)), members: new Set([...keys(MAP_METHOD_TO_INTRINSIC), "size", "@@iterator", "@@toStringTag"]),
    needs: { get: 1, set: 2, has: 1, delete: 1, forEach: 1 }, isType: nativeClass("Map", "native:map"), test: (value) => called(NATIVE_TS_MAP_INTRINSICS.isMap, [value]),
    call: (method, value, args) => mapMethodCall(method, value, args, undefined),
  },
  {
    id: "set", spread: 2, listed: (iterator) => called(NATIVE_TS_SET_INTRINSICS.toArray, [iterator]), methods: new Set(keys(SET_METHOD_TO_INTRINSIC)), members: new Set([...keys(SET_METHOD_TO_INTRINSIC), "size", "@@iterator", "@@toStringTag"]),
    needs: { add: 1, has: 1, delete: 1, forEach: 1 }, isType: nativeClass("Set", "native:set"), test: (value) => called(NATIVE_TS_SET_INTRINSICS.isSet, [value]),
    call: (method, value, args) => setMethodCall(method, value, args, undefined),
  },
  iterator("mapiter", "NativeMapIterator", "native:map", NATIVE_TS_MAP_INTRINSICS.isIterator, NATIVE_TS_MAP_INTRINSICS.iterNext),
  iterator("setiter", "NativeSetIterator", "native:set", NATIVE_TS_SET_INTRINSICS.isIterator, NATIVE_TS_SET_INTRINSICS.iterNext),
  {
    id: "promise", spread: 2, methods: new Set(keys(PROMISE_METHOD_CALLS)), members: new Set([...keys(PROMISE_METHOD_CALLS), "@@toStringTag"]),
    isType: typeIsLibPromise, test: (value) => called(NATIVE_TS_ASYNC_INTRINSICS.isTask, [value]), call: fromTable(PROMISE_METHOD_CALLS),
  },
  {
    id: "array", spread: 0, methods: new Set(keys(ARRAY_METHOD_TO_INTRINSIC, ARRAY_METHOD_TO_RUNTIME)),
    members: new Set([...keys(ARRAY_METHOD_TO_INTRINSIC, ARRAY_METHOD_TO_RUNTIME), "length", "@@iterator", "@@unscopables"]),
    isType: (type, checker) => isArrayLikeType(checker, type), test: (value) => called(NATIVE_TS_ARRAY_INTRINSICS.isArray, [value]),
    call: (method, value, args) => arrayMethodCall(method, value, args, false, undefined), callList: (method, value, list) => arrayMethodCall(method, value, [list], true, undefined),
  },
  {
    id: "string", spread: 2, methods: new Set([...keys(STRING_METHOD_TO_INTRINSIC), "concat"]),
    members: new Set([
      ...keys(STRING_METHOD_TO_INTRINSIC), "length", "byteLength", "concat", "localeCompare", "match", "matchAll", "normalize", "search",
      "toLocaleLowerCase", "toLocaleUpperCase", "@@iterator",
    ]),
    isType: (type) => typeIsString(type), test: (value) => typed(value, "string"),
    call: (method, value, args) => method === "concat" ? args.reduce(added, value) : stringMethodCall(method, value, args, undefined),
  },
  {
    id: "number", spread: 1, methods: new Set(keys(NUMBER_METHOD_CALLS)), members: new Set(keys(NUMBER_METHOD_CALLS)),
    isType: (type) => typeIs(type, (part) => part.isNumberLiteral() || (part.flags & ts.TypeFlags.Number) !== 0), test: (value) => typed(value, "number"),
    // Without a radix it is the text of any value.
    call: (method, value, args) => method === "toString" && args.length === 0 ? null : fromTable(NUMBER_METHOD_CALLS)(method, value, args),
  },
  {
    id: "any", spread: 0, methods: new Set(["toString", "valueOf"]), members: OBJECT_MEMBERS, isType: () => false,
    test: (value) => ({ kind: "Binary", op: "ne", left: value, right: { kind: "NullLiteral" } }),
    call: (method, value, args) => args.length > 0 ? null : method === "toString" ? added({ kind: "StringLiteral", value: "" }, value) : method === "valueOf" ? value : null,
  },
];

/** What gives an iterator of a Map or of a Set. */
export const ITERATOR_MAKERS: ReadonlySet<string> = new Set(["keys", "values", "entries"]);
