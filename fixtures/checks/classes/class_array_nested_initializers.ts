import { console } from "native:console";

class Leaf {
  value: number;
  constructor(value: number) { this.value = value; }
}
class Container {
  leaves: Leaf[] = [new Leaf(1), new Leaf(2), new Leaf(3)];
  calls: number = 0;
  read(): Leaf[] { this.calls++; return this.leaves; }
}
const container = new Container();
if (container.leaves.length !== 3) throw new Error("NESTED_ARRAY_HEADER");
const read = container.read();
if (read !== container.leaves || container.calls !== 1) throw new Error("NESTED_ARRAY_RETURN");
for (let i = 0; i < read.length; i++) {
  if (read[i].value !== i + 1) throw new Error("NESTED_ARRAY_ELEMENT");
}
const matrix: Leaf[][] = [[new Leaf(4), new Leaf(5)], [new Leaf(6), new Leaf(7)]];
if (matrix[0][1].value !== 5 || matrix[1][0].value !== 6) throw new Error("NESTED_ARRAY_MATRIX");
console.log("CLASS_ARRAY_NESTED_INITIALIZERS_PASS");
