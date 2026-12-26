import { console } from "native:console";

function sumPoint(iterations: number): number {
  const point = { x: 3, y: 7 };
  let acc = 0;
  for (let i = 0; i < iterations; i++) {
    acc = acc + point.x + point.y;
  }
  return acc;
}

console.log("SHAPE_OBJECT_ACCESS", sumPoint(4));
