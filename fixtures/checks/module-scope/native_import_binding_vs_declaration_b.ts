// Module B: a top-level `path` of its own (a plain string).
import "native:string";

const path = "b-path";

export function described(): string {
  return "b uses " + path;
}
