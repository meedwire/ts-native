import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { Item, Store } from "./shapes.ts";
import * as Kinds from "./shapes.ts";
import { Item as Row, rows } from "./rows.ts";
export { Item } from "./shapes.ts";

// `shapes.ts` gives nothing but types here: no word `type` is needed, and it does not run. `rows.ts` gives a value, and runs.
const item: Item = { id: 7, name: "seven" };
const sizeOf = (store: Store | null, kind: Kinds.Kind): number => kind === "store" && store !== null ? store.size : 0;
const last: Row | undefined = rows.at(-1);

describe("module-erased-names", () => {
  it("a name that is only a type is imported without the word type", () => {
    expect(item.id).toBe(7);
    expect(sizeOf(null, "store")).toBe(0);
    expect(last?.name).toBe("two");
  });
});
console.log("ERASED_NAMES_DONE");
