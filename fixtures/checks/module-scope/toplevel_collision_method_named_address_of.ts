import { console } from "native:console";
import { other } from "./toplevel_collision_method_named_address_of_a.ts";

// A method of the program called `addressOf` is not the one of `native:ffi`: the names it is given stay free to be told apart.
const name = "main";
console.log("main: " + name);
console.log("other: " + other());
