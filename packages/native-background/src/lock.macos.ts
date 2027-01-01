// The locks of `flock`: the system lets one go when the process that has it ends, however it ends.
import { foreign } from "native:ffi";
import type { i32, utf8 } from "native:ffi";

const system = foreign.lib("c");
const open = system.fn<(path: utf8, flags: i32, mode: i32) => i32>("open", { variadicFixedArity: 2 });
const close = system.fn<(file: i32) => i32>("close");
const lock = system.fn<(file: i32, how: i32) => i32>("flock");

// O_RDWR | O_CREAT | O_CLOEXEC: a program that this one starts does not keep the lock.
const FLAGS = 2 | 0x200 | 0x1000000, OWNER = 384, ALONE = 2, NOW = 4;

function opened(path: string): number {
  const file = open(path, FLAGS, OWNER);
  if (file < 0) throw new Error("native-background: could not open " + path);
  return file;
}

/** Runs `run` with the lock of `path`, waiting for who has it. */
export function between<T>(path: string, run: () => T): T {
  const file = opened(path);
  try {
    if (lock(file, ALONE) !== 0) throw new Error("native-background: could not lock " + path);
    return run();
  } finally { close(file); }
}

/** Takes the lock of `path` until the process ends. `false` when another process has it. */
export function hold(path: string): boolean {
  const file = opened(path);
  if (lock(file, ALONE | NOW) === 0) return true;
  close(file);
  return false;
}
