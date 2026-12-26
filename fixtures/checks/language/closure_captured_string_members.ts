import { console } from "native:console";
import "native:string";

// String members (`.length`, `.slice`, `.indexOf`…) of variables that a closure
// captures from a loop body or a block live in the loop's or the block's record;
// they were left as plain property reads (`item.length` was undefined).
// Checked against Node.

const later: (() => void)[] = [];
const run = (input: string): void => {
  let buffer = input;
  let index = 0;
  while (index < 3) {
    const end = buffer.indexOf(";");
    if (end < 0) break;
    const item = buffer.slice(0, end);
    buffer = buffer.slice(end + 1);
    const long = item.length > 1;
    console.log("loop " + item + " " + item.length + " " + long + " " + item.toUpperCase());
    later.push((): void => {
      console.log("later " + item + " " + item.length + " " + item.startsWith("a") + " " + buffer.length);
    });
    index++;
  }
  {
    const word = "block";
    later.push((): void => {
      console.log("block " + word.length + " " + word.slice(1, 3));
    });
  }
};
run("ab;c;def;");
for (const fn of later) fn();
console.log("CLOSURE_CAPTURED_STRING_MEMBERS_DONE");
