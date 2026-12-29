// `Object.is`: a number that is not one is itself, and 0 is not -0.
export function sameValue<T>(a: T, b: T): boolean {
  return a === b ? a !== 0 || isMinusZero(a) === isMinusZero(b) : a !== a && b !== b;
}
function isMinusZero(value: unknown): boolean { return typeof value === "number" && 1 / value < 0; }

export type DependencyList = readonly unknown[];
export function sameDeps(a: DependencyList | undefined, b: DependencyList | undefined): boolean { return a !== undefined && b !== undefined && sameList(a, b); }
// Apart, where both are lists: it runs for each hook of each component that runs.
function sameList(a: DependencyList, b: DependencyList): boolean {
  const count = a.length;
  if (count !== b.length) return false;
  for (let i = 0; i < count; i++) if (!sameValue(a[i], b[i])) return false;
  return true;
}
