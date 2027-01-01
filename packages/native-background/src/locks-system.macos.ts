// macOS: a file for each name, and the locks of `flock`, that end with the process however it ends.
import { NSBundle } from "apple:Foundation";
import { foreign } from "native:ffi";
import type { i32, ptr, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { privateFolder } from "@meedwire/native-app/files";
import { ADD, CLEAR, newEvents } from "./channel-events.ts";
import { ownProgram } from "./channel-program.ts";
import { idOfProgram, LOCKS } from "./locks-folder.ts";
import { fileOf } from "./locks-name.ts";
import type { Claim, LockSystem } from "./locks-types.ts";

const kernel = foreign.lib("c");
const make = kernel.fn<(path: utf8, mode: i32) => i32>("mkdir"), open = kernel.fn<(path: utf8, flags: i32, mode: i32) => i32>("open", { variadicFixedArity: 2 });
const close = kernel.fn<(file: i32) => i32>("close"), lock = kernel.fn<(file: i32, how: i32) => i32>("flock"), lastError = kernel.fn<() => ptr>("___error");

const ONLY_OWNER = 448, OWNER_FILE = 384, TAKEN = 35, SHARED = 1, ALONE = 2, NOW = 4;
// O_RDWR | O_CREAT | O_CLOEXEC: a program that this one starts does not keep the lock.
const FLAGS = 2 | 0x200 | 0x1000000;
const OF_FILE = -4, UNLOCKED = 0x100;

let folder: string | undefined;
function ownFolder(): string {
  if (folder !== undefined) return folder;
  const path = privateFolder(NSBundle.mainBundle.bundleIdentifier ?? idOfProgram(ownProgram())) + "/" + LOCKS;
  make(path, ONLY_OWNER);
  folder = path;
  return path;
}
function failed(what: string): Error { return new Error("native-background: could not " + what + " (" + mem.readI32(lastError()) + ")"); }

const events = newEvents();
export const system: LockSystem = {
  claim: (name: string, isShared: boolean): Claim => {
    const path = ownFolder() + "/" + fileOf(name), file = open(path, FLAGS, OWNER_FILE);
    if (file < 0) throw failed("open " + path);
    // Before the first try: a lock that ends between the two is told.
    events.watch(file, OF_FILE, ADD | CLEAR, UNLOCKED);
    return {
      isTaken: (): boolean => {
        if (lock(file, (isShared ? SHARED : ALONE) | NOW) === 0) return true;
        if (mem.readI32(lastError()) !== TAKEN) throw failed("lock " + path);
        return false;
      },
      letGo: (): void => { close(file); },
    };
  },
  changes: async (): Promise<void> => { await events.happens(undefined); },
  poke: events.poke,
};
