import { console } from "native:console";
import { Set as Unique } from "native:set";
import "native:string";

// `new Unique(s)` over a string takes its code points although the constructor is not NAMED `Set`: the
// constructor is recognised by symbol (native:set's class), not by spelling. Strong mode forbids a user
// class called `Set`, so the alias is the way to tell the two recognitions apart. Compared with Node.

const unique = new Unique<string>("あいあ😀😀");
console.log("size", unique.size);
console.log("has", unique.has("あ"), unique.has("😀"), unique.has("う"));
