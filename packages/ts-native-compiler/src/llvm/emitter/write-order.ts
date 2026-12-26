/**
 * `object[key] = value`: JavaScript evaluates the object, the key and then the value. The writer wants the value first,
 * in a register; that shows only when the value runs code that can change what the object or the key read.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 */
import type { IRNode } from "../../ir/nodes.ts";

type PropertyAssignment = Extract<IRNode, { kind: "Assignment" }>;

function nodesOf(value: unknown, visit: (node: { kind: string } & Record<string, unknown>) => boolean): boolean {
  if (typeof value !== "object" || value === null) return false;
  if (!Array.isArray(value) && "kind" in value && typeof value.kind === "string") {
    // The body of a closure runs later.
    if (value.kind === "Closure") return false;
    if (visit({ ...value, kind: value.kind })) return true;
  }
  return Object.entries(value).some(([key, child]) => key !== "loc" && nodesOf(child, visit));
}

const WRITES: ReadonlySet<string> = new Set(["Assignment", "PrefixIncDec", "PostfixIncDec"]);
const ACTIONS: ReadonlySet<string> = new Set(["Call", "TaggedTemplate", "StoreField", "SetPresence", "ClearPresence", "AwaitExpression"]);
/** What another expression can read differently after an action, besides variables. */
const MEMORY_READS: ReadonlySet<string> = new Set(["Call", "MemberAccess", "LoadField", "CheckPresence", "AwaitExpression"]);

function nameIn(value: unknown): string | null {
  return typeof value === "object" && value !== null && "kind" in value && value.kind === "Identifier" && "name" in value && typeof value.name === "string" ? value.name : null;
}

/** The node runs code that can change anything. The compiler's own reads and mathematics do not. */
function runs(node: { kind: string } & Record<string, unknown>): boolean {
  if (node.kind !== "Call") return ACTIONS.has(node.kind) || (WRITES.has(node.kind) && nameIn(node.target) === null);
  const name = nameIn(node.callee) ?? "";
  return !name.startsWith("__ntsc_math_") && !/^__ntsc_(?:string|mem)_(?!write)\w+_native$/.test(name);
}

/** The assignment runs something: the frame has room for its object, its key and its value. */
export function assignmentActs(node: PropertyAssignment): boolean {
  return [node.target, node.value].some((part) => nodesOf(part, (inner) => runs(inner) || WRITES.has(inner.kind)));
}

/** Evaluating `actor` can change what `reader` gives. A local is changed only where its name is written: a captured one lives in a record. */
function disturbs(actor: IRNode, reader: IRNode, isLocal: (name: string) => boolean): boolean {
  const written = new Set<string>();
  let anything = false;
  nodesOf(actor, (node) => {
    if (runs(node)) anything = true;
    const name = WRITES.has(node.kind) ? nameIn(node.target) : null;
    if (name !== null) written.add(name);
    return false;
  });
  if (!anything && written.size === 0) return false;
  return nodesOf(reader, (node) => {
    const name = nameIn(node);
    return name === null ? anything && MEMORY_READS.has(node.kind) : written.has(name) || (anything && !isLocal(name));
  });
}

export function orderShows(node: PropertyAssignment, isLocal: (name: string) => boolean): boolean {
  if (node.target.kind !== "MemberAccess") return false;
  const { object, property } = node.target, parts = typeof property === "string" ? [object] : [object, property];
  return parts.some((part) => disturbs(node.value, part, isLocal) || disturbs(part, node.value, isLocal));
}
