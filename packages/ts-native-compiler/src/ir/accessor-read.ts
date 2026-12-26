/** Recognizing a getter read in the IR. */
import type { IRNode } from "./nodes.ts";

/**
 * `obj.x` read through a getter: parser/lower.ts's lowerAccessorCall turns the
 * access into `obj.__ntsc_get_x()`, a Call that stands for the source's
 * PropertyAccess. Passes that correlate IR with the AST by position treat it as
 * that access (KNOWN_ISSUES §220). The receiver, or null for any other node.
 */
export function accessorReadObject(node: IRNode): IRNode | null {
  if (node.kind !== "Call" || node.args.length !== 0 || node.callee.kind !== "MemberAccess" || node.callee.computed) return null;
  const property = node.callee.property;
  return typeof property === "string" && property.startsWith("__ntsc_get_") ? node.callee.object : null;
}
