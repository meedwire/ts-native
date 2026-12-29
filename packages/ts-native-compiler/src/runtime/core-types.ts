/**
 * Canonical runtime-core heap contracts for migrated reference paths.
 */
import type { IRNode } from "../ir/nodes.ts";

export const enum HeapKind {
  Object = 1,
  Array = 2,
  Function = 3,
  Error = 4,
  String = 5,
  Number = 6,
  AsyncFrame = 7,
  ForeignHandle = 8,
}

export const enum FunctionHeapFlags {
  ClassMethod = 1,
  /** The body takes only `this` from its environment: it is called with the receiver in the environment's place. */
  ReceiverEnvironment = 2,
}

/**
 * The size word of a function: how many of its properties live in its own words. None: those are its code and what it captured, and what the
 * program writes on it goes outside (features/objects/runtime/expando.ts). The collector counts its words by the allocation.
 */
export const FUNCTION_SLOTS = 0;

/**
 * A class method (ClassMethod flag) has a third slot after code and
 * environment: its home's `super` — the base class's method table for an
 * instance method, the base class object for a static one (undefined without a
 * base). Binding a call reads it there, so `super` follows the class that
 * defines the method, not the receiver's class.
 */
export const CLASS_METHOD_HOME_SLOT = 2;

export interface RuntimeShapeDescriptor {
  id: string;
  label: string;
  properties: string[];
  /** Per-field presence data; null means the shape key is always present. */
  presence: Array<{ wordOffset: number; bit: number } | null>;
}

export interface RuntimeObjectShapeHint {
  kind: "object";
  descriptor: RuntimeShapeDescriptor;
  properties: Array<{ key: string; value: IRNode }>;
  typedLayoutId?: string;
  typedPresenceWordCount?: number;
}

export interface RuntimeArrayLiteralHint {
  kind: "array";
  elements: IRNode[];
}

export const RUNTIME_CORE_SYMBOLS = {
  getProperty: "ntsc_get_property",
  setProperty: "ntsc_set_property",
  getPropertyAt: "ntsc_get_property_at",
  setPropertyAt: "ntsc_set_property_at",
  methodEnvironment: "ntsc_method_environment",
  methodObject: "ntsc_method_object",
  hasProperty: "ntsc_has_property",
  arrayGrow: "ntsc_array_grow",
  stringAppend: "ntsc_string_append",
  stringSettle: "ntsc_string_settle",
  textJoin: "ntsc_text_join",
  getIndex: "ntsc_get_index",
  trapNotFunction: "ntsc_trap_not_function",
  trapAbsentList: "ntsc_trap_absent_list",
  trapUncaughtException: "ntsc_trap_uncaught_exception",
} as const;
