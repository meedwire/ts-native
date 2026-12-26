/**
 * Pure shape helpers for the canonical runtime core.
 */
import type { IRNode, IRObjectLiteral } from "../ir/nodes.ts";
import type {
  RuntimeObjectShapeHint,
  RuntimeShapeDescriptor,
} from "./core-types.ts";

function hashShapeKey(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

function sanitizeSegment(value: string): string {
  const sanitized = value.replace(/[^a-zA-Z0-9_]/g, "_");
  return sanitized.length > 0 ? sanitized : "shape";
}

export function createRuntimeShapeDescriptor(
  properties: readonly string[],
  presence: ReadonlyArray<{ wordOffset: number; bit: number } | null> = [],
): RuntimeShapeDescriptor {
  const normalizedPresence = properties.map((_, index) => presence[index] ?? null);
  const presenceKey = normalizedPresence.some((field) => field !== null)
    ? ":" + normalizedPresence.map((field) =>
      field ? `${field.wordOffset},${field.bit}` : "-",
    ).join("|")
    : "";
  // Each name with its length: a joined list was ambiguous (`[]` and `[""]`,
  // `["a|b"]` and `["a", "b"]` shared one descriptor, and an object got the
  // other's key list).
  const key = properties.length + "#" + properties.map((property) => property.length + ":" + property).join("|") + presenceKey;
  const hash = hashShapeKey(key);
  const suffix = sanitizeSegment(properties.join("_").slice(0, 48));
  return {
    id: `shape:${hash}:${key}`,
    label: `.L_ntsc_shape_${hash}_${suffix}`,
    properties: [...properties],
    presence: normalizedPresence,
  };
}

/**
 * The keys of a class literal that sit at the same index in the class object
 * the emitter allocates (emitClassObjectAlloc): after them come the statics,
 * `__super`, `__methods`, `__construct` and `name`, in another order than the
 * literal's. A hint past this prefix read the wrong slot (`C.name` gave a static).
 */
const CLASS_OBJECT_FIXED_KEYS = ["__classKind", "__className", "__extends", "__constructor", "__prototype", "__instanceMembers", "__staticMembers"];

export function createObjectShapeHint(
  literalParam: IRObjectLiteral,
): RuntimeObjectShapeHint {
  const isClass = literalParam.properties.some((property) =>
    property.key === "__classKind" && property.value.kind === "StringLiteral" && property.value.value === "class");
  const literal: IRObjectLiteral = isClass
    ? { ...literalParam, properties: literalParam.properties.filter((property, index) => CLASS_OBJECT_FIXED_KEYS[index] === property.key) }
    : literalParam;
  return {
    kind: "object",
    descriptor: createRuntimeShapeDescriptor(
      literal.properties.map((property) => property.key),
      literal.typedLayout?.fields.map((field) =>
        field.optional && typeof field.presenceWordOffset === "number" && typeof field.presenceBit === "number"
          ? { wordOffset: field.presenceWordOffset, bit: field.presenceBit }
          : null,
      ),
    ),
    properties: literal.properties.map((property) => ({
      key: property.key,
      value: property.value,
    })),
    typedLayoutId: literal.typedLayout?.layoutId,
    typedPresenceWordCount: literal.typedLayout?.presenceWordCount,
  };
}

export function findShapePropertyIndex(
  shape: RuntimeShapeDescriptor,
  property: string,
): number {
  return shape.properties.findIndex((entry) => entry === property);
}

export function findShapeHintProperty(
  hint: RuntimeObjectShapeHint,
  property: string,
): { index: number; value: IRNode } | null {
  const index = findShapePropertyIndex(hint.descriptor, property);
  if (index < 0) return null;
  const entry = hint.properties[index];
  if (!entry) return null;
  return { index, value: entry.value };
}

/** The place in a list that a written key names, or null: `-1`, `1.5` and `"2fa"` are names of properties, not places. */
export function resolveNumericPropertyIndex(
  property: string | IRNode,
): number | null {
  const text = typeof property === "string" ? property
    : property.kind === "StringLiteral" ? property.value
    : property.kind === "Literal" ? String(property.value)
    : null;
  return text !== null && /^(0|[1-9]\d{0,14})$/.test(text) ? Number(text) : null;
}
