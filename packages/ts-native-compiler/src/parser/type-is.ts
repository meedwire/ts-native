import ts from "typescript";

/**
 * Whether every value of `type` passes `is`, whichever way the program says the type: `T extends string` is its limit, `string & { tag: "id" }` is any
 * of its parts, and of a union all of them have to pass, `null` and `undefined` left out.
 */
export function typeIs(type: ts.Type, is: (type: ts.Type) => boolean): boolean {
  if (is(type)) return true;
  if ((type.flags & ts.TypeFlags.TypeParameter) !== 0) {
    const limit = type.getConstraint();
    return limit !== undefined && limit !== type && typeIs(limit, is);
  }
  if (type.isIntersection()) return type.types.some((part) => typeIs(part, is));
  if (!type.isUnion()) return false;
  const parts = type.types.filter((part) => (part.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) === 0);
  return parts.length > 0 && parts.every((part) => typeIs(part, is));
}
