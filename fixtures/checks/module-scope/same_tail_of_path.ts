// Two files with the same end of path and the same private names stay two: the tag of the renaming was the last two
// parts of the path, equal for both, and one of the functions took the place of the other with nothing said.
import { console } from "native:console";
import { aTwice } from "./same_tail/a/src/part";
import { bTwice } from "./same_tail/b/src/part";

const seen = String(aTwice()) + "," + String(bTwice()) + "," + String(aTwice());
if (seen !== "2,20,4") throw new Error(seen);
console.log("SAME_TAIL_OF_PATH_PASS");
