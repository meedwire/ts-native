// An index after `?.`: the whole chain is one optional read, and the element keeps its type.
import { console } from "native:console";

interface Row { readonly name: string }
interface Order { readonly code: number; readonly ids: readonly number[]; readonly rows: readonly Row[]; readonly by: Record<string, number>; readonly grid: number[][] }

const orders: Order[] = [
  { code: 1, ids: [10, 20], rows: [{ name: "a" }, { name: "b" }], by: { x: 5 }, grid: [[1, 2], [3, 4]] },
  { code: 2, ids: [], rows: [], by: {}, grid: [] },
];
function find(code: number): Order | undefined {
  return orders.find((order) => order.code === code);
}
const key = orders.length > 1 ? "x" : "y";

for (const code of [1, 2, 3]) {
  const at = code - 1;
  console.log("literal " + find(code)?.ids[0]);
  console.log("computed " + find(code)?.ids[1 - 0 * at]);
  console.log("inline " + orders.find((order) => order.code === code)?.ids[0]);
  console.log("member " + find(code)?.rows[1]?.name);
  console.log("record " + find(code)?.by[key]);
  console.log("grid " + find(code)?.grid[1]?.[0]);
  console.log("or " + ((find(code)?.ids[0] ?? -1) + 1));
  console.log("optional index " + find(code)?.ids?.[1]);
}
let runs = 0;
function next(): number {
  runs += 1;
  return 0;
}
const none = find(9)?.ids[next()];
console.log("not evaluated " + none + " " + runs);
console.log("evaluated " + find(1)?.ids[next()] + " " + runs);
console.log("LANGUAGE_OPTIONAL_CHAIN_INDEX_DONE");
