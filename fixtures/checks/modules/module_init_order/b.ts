import { console } from "native:console";
import { a } from "./a";

console.log("MODULE_INIT_B", a);
export const b = a + 1;

