// The top-level scope is flat: a name that a module takes out of an object or an array at its top level is a
// declaration like any other, and another module's own binding of that name is another one. Compared with Node.
import { console } from "native:console";
import { first, names } from "./toplevel_collision_destructured_a";
import { kept, describe, shape } from "./toplevel_collision_destructured_b";

const { label, size: total } = { label: "main", size: 3 };
const [head, ...tail] = [10, 20, 30];

console.log(label, total, head, tail.join("+"));
console.log(first("Ana Lima"), names());
console.log(describe());
console.log(kept, shape.label, shape.head);
