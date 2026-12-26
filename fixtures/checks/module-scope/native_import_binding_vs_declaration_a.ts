// Module A: `path` is the native:path import, read inside a function.
import path from "native:path";
import "native:string";

export function joined(name: string): string {
  return path.join("/a", name);
}
