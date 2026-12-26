import { log } from "./log.ts";
import { answer, twice } from "./slow.ts";
// Has no `await` of its own, and waits for the module it reads.
log(`user runs ${answer} ${twice()}`);
export const total = answer + twice();
