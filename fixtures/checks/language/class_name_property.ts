// A class's `name` (Function.prototype.name): its own name, a subclass's own,
// a class expression's binding, a static `name` the class declares, and the
// built-in errors (TypeError.name...), read directly, through a structural
// type and through `constructor`. It was undefined (net.connect's error checks
// compare `{ name: type.name }`). Checked against Node.
import { console } from "native:console";
import "native:string";

class Base {}
class Derived extends Base {}
class Named {
  static name = "custom";
}
const Expr = class {};
const holder = { Kind: class {} };

function nameOf(type: { name: string }): string {
  return type.name;
}

console.log(Base.name, Derived.name, Named.name, Expr.name, holder.Kind.name);
console.log(nameOf(Base), nameOf(Derived), nameOf(TypeError), nameOf(RangeError), nameOf(Error));
console.log(TypeError.name, SyntaxError.name, new Derived().constructor.name, new TypeError("x").constructor.name);
const types: { name: string }[] = [Base, Error, URIError];
console.log(types.map((type) => type.name).join(","));
