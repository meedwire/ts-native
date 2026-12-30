// Values by key in a file, the same on macOS, iOS, Android, Windows and Linux. The contract is in `../README.md`.
import { Map } from "native:map";
import { diskAt, type Disk } from "./disk.ts";
import { kvOver, type Kv } from "./kv.ts";

export { diskAt, type Disk } from "./disk.ts";
export { kvOver, textImage, type Kv, type KvListener, type KvState } from "./kv.ts";

const opened = new Map<string, Kv>();

/** The file `path` if `openKvAt` has it open. */
export function openedAt(path: string): Kv | undefined { return opened.get(path); }

/** The values of the file `path`, whose folder is there. The same path is the same `Kv` while it is open. Its `id` is `id`, or the path. */
export function openKvAt(path: string, id = path): Kv {
  const known = opened.get(path);
  if (known !== undefined) return known;
  const disk = diskAt(path);
  // The one that closes leaves the list, and the path can be opened again.
  const watched: Disk = {
    read: (): Uint8Array | undefined => disk.read(),
    append: (bytes: Uint8Array): void => disk.append(bytes),
    cut: (length: number): void => disk.cut(length),
    replace: (bytes: Uint8Array): void => disk.replace(bytes),
    sync: (): void => disk.sync(),
    keepBad: (bytes: Uint8Array): void => disk.keepBad(bytes),
    close: (): void => {
      opened.delete(path);
      disk.close();
    },
  };
  try {
    const kv = kvOver(watched, id);
    opened.set(path, kv);
    return kv;
  } catch (error) {
    disk.close();
    throw error;
  }
}
