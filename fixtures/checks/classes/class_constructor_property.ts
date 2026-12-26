// `x.constructor`: an own `constructor` key wins (a header named so), then a
// class instance's class, then a native error's built-in class (most specific
// first). Compared with Node.
import { console } from "native:console";
class Animal { name: string; constructor(name: string) { this.name = name; } }
class Dog extends Animal {}
class HttpError extends Error {}
const dog = new Dog("rex");
const err = new Error("x");
const typeErr = new TypeError("t");
const custom = new HttpError("h");
console.log(dog.constructor === Dog, dog.constructor === Animal, new Animal("a").constructor === Animal);
console.log(err.constructor === Error, typeErr.constructor === TypeError, typeErr.constructor === Error, new RangeError("r").constructor === RangeError);
console.log(custom.constructor === HttpError, custom.constructor === Error);
const headers: Record<string, string> = { constructor: "foo, bar" };
console.log(headers.constructor);
function make(): Dog { return new Dog("x"); }
console.log(make().constructor === Dog);
