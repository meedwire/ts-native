// What a store asks of the disk. Each system has its file (`disk.<system>.ts`), and the compiler takes the one of the target; this one stands
// for a system that has none. A disk knows nothing of records: it moves bytes, and says the truth when they did not go.
import type { Disk } from "./disk-contract.ts";

export type { Disk } from "./disk-contract.ts";

/** The disk of the file `path`, whose folder is there. A second process, or a second `diskAt` in this one, on the same file throws. */
export function diskAt(_path: string): Disk {
  throw new Error("native-kv: macOS, iOS, Android, Windows and Linux have this, and this system does not");
}
