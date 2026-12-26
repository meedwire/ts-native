import { console } from "native:console";

// Discriminante constante: o O2 dobra o switch. O `break` precisa terminar a
// cadeia de fallthrough e nunca sobrar solto no corpo inlinado.
let a = 0;
switch (1 + 1) {
  case 2:
    a += 1;
  case 3:
    a += 10;
    break;
  case 4:
    a += 100;
    break;
  default:
    a += 1000;
    break;
}

let b = 0;
switch (3 + 4) {
  case 1:
    b = 1;
    break;
  default:
    b = 9;
}

const flag = a > 0;
let c = 0;
switch (2 + 3) {
  case 5:
    if (flag) {
      c = 5;
      break;
    }
    c = 6;
    break;
}

let d = 0;
for (let i = 0; i < 3; i++) {
  switch (0 + 1) {
    case 1:
      if (i === 1) continue;
      d += 1;
      break;
  }
  d += 10;
}

console.log("SWITCH_CONST_BREAK", a, b, c, d);
