type Obj = {
  x?: number;
  y: number;
};

const a: Obj = { y: 1 };
const b: Obj = { x: 9, y: 2 };

const r1 = a?.x;
const r2 = b?.x;
const done = r1 ?? r2;
