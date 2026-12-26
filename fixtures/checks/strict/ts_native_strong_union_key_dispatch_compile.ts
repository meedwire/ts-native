type Obj = {
  x: number;
  y: number;
};

type Key = "x" | "y";

function pickKey(flag: number): Key {
  if (flag > 0) return "x";
  return "y";
}

const obj: Obj = { x: 1, y: 2 };
let key: Key = pickKey(1);
const a = obj[key];
key = pickKey(0);
obj[key] = a + 1;

const done = obj.x + obj.y;
