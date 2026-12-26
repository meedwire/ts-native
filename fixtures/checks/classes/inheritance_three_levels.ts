import { console } from "native:console";
import { EventEmitter } from "native:events";

// Methods inherited from a grandparent (and from EventEmitter two levels up)
// are methods of the instance; `super.m()` reaches up the chain. Only the
// immediate base's methods were copied ("attempted to call non-function").
// Checked against Node.

class A {
  greet(): string {
    return "A.greet";
  }
  name(): string {
    return "A";
  }
}
class B extends A {
  mid(): string {
    return "B.mid";
  }
  name(): string {
    return "B<" + super.name() + ">";
  }
}
class C extends B {
  own(): string {
    return "C.own";
  }
  name(): string {
    return "C<" + super.name() + ">";
  }
}
const c = new C();
console.log(c.own() + " " + c.mid() + " " + c.greet() + " " + c.name());

class Transport extends EventEmitter {}
class Connection extends Transport {}
const connection = new Connection();
connection.on("ready", (value: number): void => {
  console.log("ready " + value);
});
console.log("emit " + connection.emit("ready", 7) + " " + connection.listenerCount("ready"));
console.log("INHERITANCE_THREE_LEVELS_DONE");
