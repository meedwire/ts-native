import { console } from "native:console";
import { type Shape } from "./types";

export { type Shape as PublicShape } from "./types";

const shape: Shape = { size: 7 };
if (shape.size !== 7) throw new Error("type-only import changed runtime output");
console.log("MODULE_TYPE_ONLY_GRAPH_PASS");
