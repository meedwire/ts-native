/** `Object.is`: `NaN` is itself, and `0` is not `-0`. */
export function same<T>(a: T, b: T): boolean {
  if (typeof a !== "number" || typeof b !== "number") return a === b;
  return a === b ? a !== 0 || 1 / a === 1 / b : a !== a && b !== b;
}
