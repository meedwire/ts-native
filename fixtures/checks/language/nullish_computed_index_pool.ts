// `list[a ? b : c ? d : e] ?? spare` after a loop that reads `?.`: the nullish flag took the register of the value it tests,
// and the value came out `undefined` (the temp pool of arm64 had gone around).
import { console } from "native:console";
type Length = { kind: "length"; value: number };
type Word = { kind: "keyword"; value: string };
type Scalar = Length | Word;
type Value = Scalar | { kind: "list"; items: Scalar[] };

const spare: Length = { kind: "length", value: -1 };
let out = "";
function push(i: number, v: Scalar): void { out += i.toString() + ":" + v.kind + ":" + (v.kind === "length" ? v.value.toString() : v.value) + " "; }

function corners(value: Value): void {
  if (value.kind !== "list") return;
  let count = 0;
  while (count < value.items.length && count < 4 && value.items[count]?.kind !== "keyword") count += 1;
  for (let i = 0; i < 4 && count > 0; i++) push(i, value.items[i < count ? i : i === 3 && count > 1 ? 1 : i - 2 < 0 ? 0 : i - 2] ?? spare);
}
function first(value: Value, n: number): void {
  if (value.kind !== "list") return;
  let c = 0;
  while (c < n && value.items[c]?.kind !== "keyword") c += 1;
  const i = n - n;
  push(i, value.items[i < c ? i : i === 3 ? 1 : 0] ?? spare);
  push(9, value.items[i < c ? n + 5 : i === 3 ? 1 : 0] ?? spare);
}
const px = (value: number): Length => ({ kind: "length", value });
corners({ kind: "list", items: [px(8), px(0), px(0), px(8)] });
corners({ kind: "list", items: [px(8), px(3)] });
corners({ kind: "list", items: [px(1), px(2), px(3), { kind: "keyword", value: "/" }] });
first({ kind: "list", items: [px(7), px(6)] }, 2);
console.log(out);
console.log("NULLISH_COMPUTED_INDEX_POOL_DONE");
