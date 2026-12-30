// macOS, and iOS by `disk.ios.ts`: the numbers of <sys/fcntl.h> of Apple.
import { posixDisk } from "./disk-posix.ts";
import type { Disk } from "./disk-contract.ts";

export type { Disk } from "./disk-contract.ts";

export function diskAt(path: string): Disk {
  return posixDisk(path, { create: 0x200, truncate: 0x400, append: 0x8, closeOnExec: 0x1000000 });
}
