// Module A: its top-level code calls its own function, which reads A's
// `path` import, while B (imported later) has a `path` import of its own.
import path from "native:path";
import "native:string";

function under(name: string): string {
  return path.join("/base", name);
}

export const first = under("a.txt");
