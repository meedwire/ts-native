/**
 * `value as T` of a value whose type promises nothing (`object`, `{}`): what `T` says of it was never checked, and a field that is not there is
 * read as if it were. A cast to a wider type, or to one that the checker already knows the value to be, is not one of these.
 */
import ts from "typescript";

/** `object` or `{}`: any object is one, with any fields. */
function promisesNothing(type: ts.Type, checker: ts.TypeChecker): boolean {
  if (type.flags & ts.TypeFlags.NonPrimitive) return true;
  return (type.flags & ts.TypeFlags.Object) !== 0 && checker.getPropertiesOfType(type).length === 0 && checker.getIndexInfosOfType(type).length === 0 &&
    type.getCallSignatures().length === 0 && type.getConstructSignatures().length === 0;
}

const argumentsOf = (type: ts.Type, checker: ts.TypeChecker): readonly ts.Type[] =>
  (type.flags & ts.TypeFlags.Object) !== 0 && ((type as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference) !== 0 ? checker.getTypeArguments(type as ts.TypeReference) : [];

/** The part of `source` that says nothing of what `target` needs: itself, one of a union, or a list or a `Map` of them. */
export function unprovenPart(source: ts.Type, target: ts.Type, checker: ts.TypeChecker): ts.Type | null {
  if (checker.isTypeAssignableTo(source, target)) return null;
  if (source.isUnion()) {
    for (const part of source.types) {
      const found = unprovenPart(part, target, checker);
      if (found !== null) return found;
    }
    return null;
  }
  return promisesNothing(source, checker) || argumentsOf(source, checker).some((one) => promisesNothing(one, checker)) ? source : null;
}
