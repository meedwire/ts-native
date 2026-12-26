// The order in which the values of an object literal run.
import type { IRObjectLiteral } from "./nodes.ts";

/** The positions of `properties` in the order the program wrote them: the layout keeps the properties in the type's order. */
export function writtenOrder(literal: IRObjectLiteral): readonly number[] {
  const order = literal.writtenOrder;
  if (order === undefined) return literal.properties.map((_, index) => index);
  if (order.length !== literal.properties.length) throw new Error("[ir] `writtenOrder` does not match the properties of its object literal");
  return order;
}
