// Module B: the same local name for the same native import.
import path from "native:path";
import "native:string";

export function resolved(name: string): string {
  return path.resolve("/root", name);
}
