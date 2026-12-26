// What cannot go to another thread does not compile, and the error says which variable and why.
import { Map } from "native:map";
import { background, parallel } from "native:threads";

const seen: string[] = [];
function count(): number { return seen.length; }

export function run(send: () => void, ages: Map<string, number>): void {
  let total = 0;
  void background(() => { send(); return 1; });
  void background(() => { total += 1; return ages.size; });
  void parallel([1, 2], (n) => n + count());
  void total;
}
