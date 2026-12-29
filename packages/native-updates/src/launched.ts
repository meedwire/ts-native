// What the app gets from the launcher that opened it. Where there is no launcher the app runs the version it is, and nothing changes it.
import type { Launched } from "./launch.ts";

/** Once, when the app starts. */
export function launched(): Launched | null { return null; }
