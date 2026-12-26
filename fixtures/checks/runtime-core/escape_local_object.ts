import { console } from "native:console";

function sumLocalObject(): number {
  const point = { x: 20, y: 22 };
  return point.x + point.y;
}

console.log("ESCAPE_LOCAL_OBJECT", sumLocalObject());
