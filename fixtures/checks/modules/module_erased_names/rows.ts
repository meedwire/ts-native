import { console } from "native:console";
import { Item } from "./shapes.ts";
export { Item } from "./shapes.ts";

export const rows: readonly Item[] = [{ id: 1, name: "one" }, { id: 2, name: "two" }];

console.log("ROWS_RAN");
