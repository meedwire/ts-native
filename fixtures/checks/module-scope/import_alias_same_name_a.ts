// Helper of import_alias_same_name.ts: its own `f` and `g`, which the importer
// binds under each other's names.
export function f(): number {
  return 2;
}

export function g(): number {
  return f() + 2;
}

export const label = "a";
