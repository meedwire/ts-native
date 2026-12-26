// The children of an IR node, whatever its kind.
import type { IRNode } from "./nodes.ts";

// Metadata fields never hold IR nodes.
const SKIP_KEYS = new Set(["loc", "typedLayout", "writtenOrder", "typedDispatch", "receiverType"]);

export function isNode(value: unknown): value is IRNode {
  return typeof value === "object" && value !== null && typeof (value as { kind?: unknown }).kind === "string";
}

/** The node with each child replaced by what `fn` gives for it. */
export function mapChildren(node: IRNode, fn: (child: IRNode) => IRNode): IRNode {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (SKIP_KEYS.has(key)) {
      out[key] = value;
    } else if (isNode(value)) {
      out[key] = fn(value);
    } else if (Array.isArray(value)) {
      out[key] = value.map((item: unknown) => {
        if (isNode(item)) return fn(item);
        // ObjectLiteral properties: { key, value }.
        if (typeof item === "object" && item !== null && isNode((item as { value?: unknown }).value)) {
          return { ...(item as object), value: fn((item as { value: IRNode }).value) };
        }
        return item;
      });
    } else {
      out[key] = value;
    }
  }
  return out as unknown as IRNode;
}
