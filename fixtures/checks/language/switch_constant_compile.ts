import { console } from "native:console";

let hit = 0;
switch (2) {
  case 2:
    hit = 2;
    break;
  default:
    hit = 9;
    break;
}

console.log("SWITCH_CONST_COMPILE_DONE", hit);
