// toString() / valueOf() of a string is the string itself. Compared with Node.
import { console } from "native:console";
import "native:string";

const text: string = "abc";
const chunk: string = String(42);
console.log(text.toString() + " " + text.valueOf() + " " + chunk.toString().length + " " + (text.toString() === text));
