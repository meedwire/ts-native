import { console } from "native:console";

// Built-in error constructors, classes that extend them, and `instanceof` over
// user classes and built-ins, with JavaScript's results. Checked against Node.

class Animal {
  legs = 4;
}
class Dog extends Animal {
  bark(): string {
    return "woof";
  }
}
class Cat {}

const dog = new Dog();
const cat = new Cat();
console.log("class chain " + (dog instanceof Dog) + " " + (dog instanceof Animal) + " " + (dog instanceof Cat) + " " + (cat instanceof Animal));
console.log("plain object " + ({ legs: 4 } instanceof Animal));

const typeError = new TypeError("bad type");
console.log("TypeError " + typeError.name + " " + typeError.message + " " + (typeError instanceof TypeError) + " " + (typeError instanceof Error) + " " + (typeError instanceof RangeError));
const rangeError = new RangeError("out of range");
console.log("RangeError " + rangeError.name + " " + (rangeError instanceof RangeError) + " " + (rangeError instanceof Error));
const plain = new Error("plain");
console.log("Error " + plain.name + " " + plain.message + " " + (plain instanceof Error) + " " + (plain instanceof TypeError));
const called = TypeError("without new");
console.log("called " + called.name + " " + called.message + " " + (called instanceof TypeError));
const syntax = new SyntaxError("s");
const reference = new ReferenceError("r");
console.log("others " + syntax.name + " " + reference.name + " " + (syntax instanceof SyntaxError) + " " + (reference instanceof ReferenceError));

class HttpError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.name = "HttpError";
    this.code = code;
  }
}
const httpError = new HttpError("not found", "E_NOT_FOUND");
console.log("subclass " + httpError.name + " " + httpError.message + " " + httpError.code);
console.log("subclass instanceof " + (httpError instanceof HttpError) + " " + (httpError instanceof Error) + " " + (httpError instanceof TypeError));

class ArgumentError extends TypeError {
  constructor(argument: string) {
    super("invalid " + argument);
    this.name = "ArgumentError";
  }
}
const argumentError = new ArgumentError("path");
console.log("TypeError subclass " + argumentError.name + " " + argumentError.message + " " + (argumentError instanceof ArgumentError) + " " + (argumentError instanceof TypeError) + " " + (argumentError instanceof Error) + " " + (argumentError instanceof RangeError));

try {
  throw httpError;
} catch (error) {
  if (error instanceof HttpError) console.log("caught " + error.code);
  else console.log("caught other");
}

function describe(value: unknown): string {
  if (value instanceof TypeError) return "type:" + value.message;
  if (value instanceof Error) return "error:" + value.message;
  return "other";
}
console.log("narrowing " + describe(argumentError) + " " + describe(httpError) + " " + describe(1) + " " + describe("s") + " " + describe(null));
console.log("builtins " + ([1] instanceof Array) + " " + (dog instanceof Object) + " " + (describe instanceof Function));
console.log("ERRORS_AND_INSTANCEOF_DONE");
