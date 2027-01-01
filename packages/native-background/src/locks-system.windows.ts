// Windows: a file for each name, and the locks of `LockFileEx`, that end with the process however it ends.
import { foreign } from "native:ffi";
import type { i32, ptr, u32 } from "native:ffi";
import { mem } from "native:mem";
import { appInfo, privateFolder } from "@meedwire/native-app/files";
import { withWide } from "@meedwire/native-win32/text";
import { hasFailed, hasStarted, isGoing, newEvents } from "./channel-events.ts";
import { ownProgram } from "./channel-program.ts";
import { idOfProgram, LOCKS } from "./locks-folder.ts";
import { fileOf } from "./locks-name.ts";
import type { Claim, LockSystem } from "./locks-types.ts";

const kernel = foreign.lib("kernel32");
const make = kernel.fn<(path: ptr, security: ptr) => i32>("CreateDirectoryW"), close = kernel.fn<(handle: ptr) => i32>("CloseHandle"), lastError = kernel.fn<() => u32>("GetLastError");
const openFile = kernel.fn<(path: ptr, access: u32, share: u32, security: ptr, how: u32, flags: u32, like: ptr) => ptr>("CreateFileW");
const lock = kernel.fn<(file: ptr, how: u32, zero: u32, bytes: u32, high: u32, later: ptr) => i32>("LockFileEx");

const READ_WRITE = 0xc0000000, WITH_OTHERS = 3, OPEN_ALWAYS = 4, LATER = 0x40000000, NONE = 0xffffffff, ALONE = 2;

let folder: string | undefined;
function ownFolder(): string {
  if (folder !== undefined) return folder;
  const path = privateFolder(appInfo().id ?? idOfProgram(ownProgram())) + "\\" + LOCKS;
  withWide(path, (at) => make(at, 0));
  folder = path;
  return path;
}
function failed(what: string): Error { return new Error("native-background: could not " + what + " (" + lastError() + ")"); }

const events = newEvents();
export const system: LockSystem = {
  claim: (name: string, isShared: boolean): Claim => {
    const path = ownFolder() + "\\" + fileOf(name);
    const file = withWide(path, (at) => mem.addr(openFile(at, READ_WRITE, WITH_OTHERS, 0, OPEN_ALWAYS, LATER, 0)));
    // INVALID_HANDLE_VALUE is -1, and a handle fits in 32 bits.
    if (file <= 0 || file >= NONE) throw failed("open " + path);
    // Windows keeps the line between the processes: this asks once, and it tells when the lock is ours.
    const later = events.newLater();
    if (!hasStarted(lock(file, isShared ? 0 : ALONE, 0, 1, 0, later))) {
      const error = failed("lock " + path);
      close(file);
      events.giveBack(later);
      throw error;
    }
    // The start cleared the event, which may have told of another lock.
    events.poke();
    return {
      isTaken: (): boolean => {
        if (isGoing(later)) return false;
        if (hasFailed(later)) throw new Error("native-background: could not lock " + path);
        return true;
      },
      letGo: (): void => {
        close(file);
        events.giveBack(later);
      },
    };
  },
  changes: async (): Promise<void> => { await events.happens(undefined); },
  poke: events.poke,
};
