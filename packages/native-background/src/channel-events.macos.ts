import { foreign } from "native:ffi";
import type { i32, ptr } from "native:ffi";
import { mem } from "native:mem";
import { worker, type Worker } from "native:threads";
import { free, take, withMemory } from "./channel-memory.ts";
import type { Events } from "./channel-types.ts";

const system = foreign.lib("c");
const newQueue = system.fn<() => i32>("kqueue"), events = system.fn<(queue: i32, changes: ptr, changed: i32, out: ptr, room: i32, time: ptr) => i32>("kevent");
const control = system.fn<(file: i32, what: i32, value: i32) => i32>("fcntl", { variadicFixedArity: 2 });

const EVENT_BYTES = 32, POKED = -10, TRIGGER = 0x01000000, SET_CLOSE_ON_EXEC = 2, CLOSE_ON_EXEC = 1;
/** A kind of event for as long as the file is open, for one time, and one that is told once and not until somebody takes it. */
export const ADD = 1, ONCE = 16, CLEAR = 32;

interface Wait { readonly queue: number; readonly ms: number }
/** How many events there are: none when the time ends. Below zero there is no end to the time. */
function sleep({ queue, ms }: Wait): number {
  const at = take(EVENT_BYTES + 16);
  mem.writeUsize(at, EVENT_BYTES, Math.floor(ms / 1000));
  mem.writeUsize(at, EVENT_BYTES + 8, ms % 1000 * 1_000_000);
  const count = events(queue, 0, 0, at, 1, ms < 0 ? 0 : at + EVENT_BYTES);
  free(at);
  return count;
}

export interface FileEvents extends Events {
  watch(file: number, filter: number, flags: number, note: number): void;
}
export function newEvents(): FileEvents {
  const queue = newQueue();
  if (queue < 0) throw new Error("native-background: macOS gives no queue of events");
  control(queue, SET_CLOSE_ON_EXEC, CLOSE_ON_EXEC);
  const watch = (file: number, filter: number, flags: number, note: number): void => {
    withMemory(EVENT_BYTES, (at): void => {
      mem.writeUsize(at, 0, file);
      mem.writeI16(at, 8, filter);
      mem.writeU16(at, 10, flags);
      mem.writeU32(at, 12, note);
      if (events(queue, at, 1, 0, 0, 0) !== 0) throw new Error("native-background: macOS does not tell what happens to a file");
    });
  };
  watch(0, POKED, ADD | CLEAR, 0);
  let sleeper: Worker<Wait, number> | undefined;
  return {
    watch,
    happens: async (ms: number | undefined): Promise<boolean> => {
      sleeper ??= worker(() => (wait: Wait): number => sleep(wait));
      return await sleeper.send({ queue, ms: ms ?? -1 }) !== 0;
    },
    poke: (): void => { watch(0, POKED, 0, TRIGGER); },
    pause: (ms: number): void => { sleep({ queue, ms }); },
  };
}
