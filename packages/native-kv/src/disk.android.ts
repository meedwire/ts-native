// Android, and Linux by `disk.linux.ts`: the numbers of <asm-generic/fcntl.h>.
import { posixDisk } from "./disk-posix.ts";
import type { Disk } from "./disk-contract.ts";

export type { Disk } from "./disk-contract.ts";

export function diskAt(path: string): Disk {
  return posixDisk(path, { create: 0o100, truncate: 0o1000, append: 0o2000, closeOnExec: 0o2000000 });
}
