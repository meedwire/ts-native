/**
 * Classes keep their `__construct` (lowerClassConstruct) only when some `new`
 * of the program — its sources or a woven runtime — targets a value that is
 * not a class's name (`dynamicTarget`, KNOWN_ISSUES §210). Otherwise the
 * construct functions and the class objects' `__construct` slots go: a program
 * that never builds a class from a value pays nothing for it.
 */
import type { TopLevelStmt } from "../ir/nodes.ts";

const CONSTRUCT_PREFIX = "__class_construct_";

function hasDynamicNew(value: unknown, seen: Set<object>): boolean {
  if (value === null || typeof value !== "object") return false;
  if (seen.has(value)) return false;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) if (hasDynamicNew(item, seen)) return true;
    return false;
  }
  const node = value as { kind?: unknown; dynamicTarget?: unknown; [key: string]: unknown };
  if (node.kind === "Call" && node.dynamicTarget === true) return true;
  for (const key in node) {
    if (key === "loc") continue;
    if (hasDynamicNew(node[key], seen)) return true;
  }
  return false;
}

function dropConstructSlots(value: unknown, seen: Set<object>): void {
  if (value === null || typeof value !== "object") return;
  if (seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) dropConstructSlots(item, seen);
    return;
  }
  const node = value as { kind?: unknown; properties?: Array<{ key: string; value: unknown }>; [key: string]: unknown };
  if (node.kind === "ObjectLiteral" && Array.isArray(node.properties) &&
    node.properties.some((property) => property.key === "__classKind")) {
    node.properties = node.properties.filter((property) => property.key !== "__construct");
  }
  for (const key in node) {
    if (key === "loc") continue;
    dropConstructSlots(node[key], seen);
  }
}

export function stripUnusedClassConstructs(statements: TopLevelStmt[]): TopLevelStmt[] {
  if (hasDynamicNew(statements, new Set())) return statements;
  dropConstructSlots(statements, new Set());
  return statements.filter((stmt) => !(stmt.kind === "function" && stmt.name.startsWith(CONSTRUCT_PREFIX)));
}
