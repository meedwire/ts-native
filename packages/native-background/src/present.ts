/** What Java may answer with nothing, and never does here. */
export function present<T>(value: T | null, what: string): T {
  if (value === null) throw new Error("native-background: this Android has no " + what);
  return value;
}
