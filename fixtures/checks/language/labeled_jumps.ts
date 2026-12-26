import { console } from "native:console";

// `break label` / `continue label` reach the labeled statement (the label was
// dropped in lowering, so they acted on the innermost loop), and a standalone
// block is its own scope.
let pairs = "";
outer: for (let a = 0; a < 3; a++) {
  for (let b = 0; b < 3; b++) {
    if (b === 1) continue outer;
    if (a === 2) break outer;
    pairs += a + "" + b + " ";
  }
}
console.log("for [" + pairs + "]");

let rows = 0;
let i = 0;
scan: while (i < 5) {
  i++;
  let j = 0;
  do {
    j++;
    if (j === 2) continue scan;
    if (i === 4) break scan;
    rows++;
  } while (j < 3);
}
console.log("while rows=" + rows + " i=" + i);

let picked = "";
pick: for (const value of [1, 2, 3, 4]) {
  switch (value) {
    case 2:
      continue pick;
    case 4:
      break pick;
    default:
      picked += value;
  }
}
console.log("switch [" + picked + "]");

const shadow = 1;
{
  const shadow = 2;
  console.log("block inner " + shadow);
}
console.log("block outer " + shadow);
console.log("LABELED_JUMPS_DONE");
