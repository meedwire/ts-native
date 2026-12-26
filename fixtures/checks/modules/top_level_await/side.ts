import { log } from "./log.ts";
// Does not import `slow.ts`: runs while it waits.
log("side runs");
export const side = "side";
