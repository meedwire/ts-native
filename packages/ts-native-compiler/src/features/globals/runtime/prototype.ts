/**
 * What a program can know of prototypes, woven only when a source asks (`Object.getPrototypeOf`, `setPrototypeOf`, `create(null)`, `Object.prototype`).
 * An object here has a shape and maybe a class, no chain to look a name up in. So a prototype is a thing to compare: of an instance, the table of the
 * methods of its class, which `C.prototype` also gives; of the rest, one mark for each kind. `null` is a bit in the size that the collector keeps before
 * the object, beside the one of `Object.freeze` (frozen.ts).
 */
import { __ntsc_json_object_keys_api, __ntsc_json_plain_get_property_api, __ntsc_mem_value_address_native } from "native:ts";
import { mem } from "native:mem";

const __NTSC_PROTOTYPE_BACK = 48;
const __NTSC_PROTOTYPE_NULL = 2;
const __NTSC_PROTOTYPE_OBJECT = 1; // HeapKind.Object
const __NTSC_PROTOTYPE_OWN_SHAPE = 87395438548312; // The mark that expando.ts writes.

class __NtscPrototype {
  readonly kind: string;
  readonly above: __NtscPrototype | null;
  constructor(kind: string, above: __NtscPrototype | null) {
    this.kind = kind;
    this.above = above;
  }
}

const __ntsc_prototype_marks: __NtscPrototype[] = [];
/** The tables that were given, each with its class: what is above one of them is asked of the class. */
const __ntsc_prototype_tables: unknown[] = [];
const __ntsc_prototype_classes: unknown[] = [];

function __ntsc_prototype_mark(kind: string, above: string): __NtscPrototype {
  for (const one of __ntsc_prototype_marks) if (one.kind === kind) return one;
  const made = new __NtscPrototype(kind, above === "" ? null : __ntsc_prototype_mark(above, above === "Object" ? "" : "Object"));
  __ntsc_prototype_marks.push(made);
  return made;
}

const __ntsc_prototype_plain = __ntsc_prototype_mark("Object", "");
/** The last shape of the compiler whose objects are plain, and the last class asked with its table: a loop asks of the same ones. */
let __ntsc_prototype_plain_shape = 0;
let __ntsc_prototype_last_class: unknown = undefined;
let __ntsc_prototype_last_table: unknown = undefined;

/** `Object.prototype` */
export function __ntsc_object_prototype(): unknown {
  return __ntsc_prototype_plain;
}

/** The shape of an object when the compiler made it, or 0: one that gained a key has a shape of its own heap (objects/runtime/expando.ts). */
function __ntsc_prototype_shape(value: unknown): number {
  const address = __ntsc_mem_value_address_native(value);
  if (mem.wordBytes() !== 8 || mem.readUsize(address, 0) !== __NTSC_PROTOTYPE_OBJECT) return 0;
  const shape = mem.readUsize(address, 16);
  return shape === 0 || mem.readUsize(shape - 16, 0) === __NTSC_PROTOTYPE_OWN_SHAPE ? 0 : shape;
}

/** By the place of the class in NATIVE_BUILTIN_ERRORS (parser/builtin-errors.ts). */
function __ntsc_prototype_error(index: number): unknown {
  return index === 0 ? __ntsc_prototype_mark("Error", "Object") : __ntsc_prototype_mark("Error " + index, "Error");
}

function __ntsc_prototype_table(of: unknown): unknown {
  const builtin = __ntsc_json_plain_get_property_api<unknown>(of, "__ntsc_builtin_index");
  if (typeof builtin === "number" && !__ntsc_prototype_inherits_index(of, builtin)) return __ntsc_prototype_error(builtin);
  const table = __ntsc_json_plain_get_property_api<unknown>(of, "__methods");
  if (__ntsc_prototype_tables.indexOf(table) < 0) {
    __ntsc_prototype_tables.push(table);
    __ntsc_prototype_classes.push(of);
  }
  return table;
}

/** The statics of a class come with the ones of its base: a class of the program that extends an error has the index of the error too. */
function __ntsc_prototype_inherits_index(of: unknown, index: number): boolean {
  const above = __ntsc_json_plain_get_property_api<unknown>(of, "__extends");
  return above !== undefined && above !== null && __ntsc_json_plain_get_property_api<unknown>(above, "__ntsc_builtin_index") === index;
}

function __ntsc_prototype_bits(value: unknown): number {
  return mem.readU8(__ntsc_mem_value_address_native(value) - __NTSC_PROTOTYPE_BACK, 0);
}

/** `Object.getPrototypeOf(value)`. `instance`: by its type the value is of a class, so one without a class is a prototype itself. */
export function __ntsc_prototype_of(value: unknown, instance: boolean): unknown {
  if (value === null || value === undefined) throw new TypeError("Cannot convert undefined or null to object");
  if (typeof value === "function") {
    const above = __ntsc_json_plain_get_property_api<unknown>(value, "__extends");
    return above === undefined || above === null ? __ntsc_prototype_mark("Function", "Object") : above;
  }
  if (typeof value !== "object") return __ntsc_prototype_mark(typeof value, "Object");
  const shape = instance ? 0 : __ntsc_prototype_shape(value);
  if (shape !== 0 && shape === __ntsc_prototype_plain_shape && (__ntsc_prototype_tables.length === 0 || __ntsc_prototype_tables.indexOf(value) < 0)) return (__ntsc_prototype_bits(value) & __NTSC_PROTOTYPE_NULL) !== 0 ? null : __ntsc_prototype_plain;
  if (value instanceof __NtscPrototype) return value.above;
  if (Array.isArray(value)) return __ntsc_prototype_mark("Array", "Object");
  const own = __ntsc_json_plain_get_property_api<unknown>(value, "__class");
  if (own !== undefined && own !== null) {
    if (own !== __ntsc_prototype_last_class) {
      __ntsc_prototype_last_table = __ntsc_prototype_table(own);
      __ntsc_prototype_last_class = own;
    }
    return __ntsc_prototype_last_table;
  }
  if (value instanceof Error) {
    if (value instanceof TypeError) return __ntsc_prototype_error(1);
    if (value instanceof RangeError) return __ntsc_prototype_error(2);
    if (value instanceof SyntaxError) return __ntsc_prototype_error(3);
    if (value instanceof ReferenceError) return __ntsc_prototype_error(4);
    if (value instanceof EvalError) return __ntsc_prototype_error(5);
    if (value instanceof URIError) return __ntsc_prototype_error(6);
    if (value instanceof AggregateError) return __ntsc_prototype_error(7);
    return __ntsc_prototype_error(0);
  }
  const given = __ntsc_prototype_tables.indexOf(value);
  if (given >= 0) {
    const above = __ntsc_json_plain_get_property_api<unknown>(__ntsc_prototype_classes[given], "__extends");
    return above === undefined || above === null ? __ntsc_object_prototype() : __ntsc_prototype_table(above);
  }
  if (instance) throw new TypeError("Object.getPrototypeOf of a prototype is not supported by ts-native");
  if ((__ntsc_prototype_bits(value) & __NTSC_PROTOTYPE_NULL) !== 0) return null;
  // A Map, a Date and the other objects that the library makes have a first key of the runtime.
  const keys = __ntsc_json_object_keys_api(value), first = keys.length === 0 ? "" : keys[0]!;
  if (first.startsWith("__ntsc_") && !first.startsWith("__ntsc_get_") && !first.startsWith("__ntsc_set_")) return __ntsc_prototype_mark(first, "Object");
  if (shape !== 0) __ntsc_prototype_plain_shape = shape;
  return __ntsc_prototype_plain;
}

function __ntsc_prototype_drop(value: unknown): void {
  mem.writeU8(__ntsc_mem_value_address_native(value) - __NTSC_PROTOTYPE_BACK, 0, __ntsc_prototype_bits(value) | __NTSC_PROTOTYPE_NULL);
}

/** `Object.create(null)` */
export function __ntsc_object_create_null(): unknown {
  const made: Record<string, unknown> = {};
  __ntsc_prototype_drop(made);
  return made;
}

/** `Object.setPrototypeOf(value, prototype)`: the one it has, or `null` and `Object.prototype` for a plain object. */
export function __ntsc_set_prototype(value: unknown, prototype: unknown): unknown {
  const now = __ntsc_prototype_of(value, false);
  if (now === prototype) return value;
  const plain = __ntsc_object_prototype();
  if ((now !== null && now !== plain) || (prototype !== null && prototype !== plain)) throw new TypeError("Object.setPrototypeOf cannot change the class of an object in ts-native; in a constructor, use new.target.prototype");
  if ((__ntsc_prototype_bits(value) & 1) !== 0) throw new TypeError("Object.setPrototypeOf of a frozen object");
  if (prototype === null) __ntsc_prototype_drop(value);
  else mem.writeU8(__ntsc_mem_value_address_native(value) - __NTSC_PROTOTYPE_BACK, 0, __ntsc_prototype_bits(value) - __NTSC_PROTOTYPE_NULL);
  return value;
}
