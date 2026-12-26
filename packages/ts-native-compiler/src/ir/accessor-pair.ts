/** The two slots of `get`/`set` of an object literal (lowering, `features/objects/runtime/accessors.ts`). */
const GET = "__ntsc_get_", SET = "__ntsc_set_";

/**
 * What the lists of keys see in each slot of a shape with such pairs: the name in the getter's, nothing (null) in the
 * setter's, and the key itself in the others. The objects of a class keep their accessors out of the lists by another way.
 */
export function listedKeys(properties: readonly string[]): Array<string | null> {
  const isPair = (index: number): boolean => {
    const getter = properties[index], setter = properties[index + 1];
    return getter !== undefined && setter !== undefined && getter.startsWith(GET) && setter === SET + getter.slice(GET.length);
  };
  if (properties.includes("__class") || properties.includes("__classKind")) return [...properties];
  return properties.map((key, index) => isPair(index) ? key.slice(GET.length) : isPair(index - 1) ? null : key);
}
