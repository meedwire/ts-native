// A namespace that only has types is not there when the program runs.
import { console } from "native:console";
namespace Shape {
  export interface Point { x: number }
  export type Line = readonly [Point, Point];
  export namespace Deep { export type Name = "a" | "b" }
}
const line: Shape.Line = [{ x: 1 }, { x: 4 }];
const name: Shape.Deep.Name = "b";
console.log(line[1].x - line[0].x, name);
