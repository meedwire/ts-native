import { foreign } from "native:ffi";
import type { i32, ptr, u32 } from "native:ffi";
import { mem } from "native:mem";
import { worker, type Worker } from "native:threads";
import { free, take } from "./channel-memory.ts";
import type { Events } from "./channel-types.ts";

const kernel = foreign.lib("kernel32"), lastError = kernel.fn<() => u32>("GetLastError");
const newEvent = kernel.fn<(security: ptr, manual: i32, set: i32, name: ptr) => ptr>("CreateEventW"), set = kernel.fn<(event: ptr) => i32>("SetEvent");
const waitFor = kernel.fn<(handle: ptr, ms: u32) => u32>("WaitForSingleObject");

const FOREVER = 0xffffffff, TIME_ENDED = 258, LATER_BYTES = 32, PENDING = 997, IS_PENDING = 0x103;

interface Wait { readonly event: number; readonly ms: number }
function sleep({ event, ms }: Wait): boolean { return waitFor(event, ms) !== TIME_ENDED; }

/**
 * What Windows needs for something that ends later (`OVERLAPPED`). All of them set one event, and each says by itself if it ended: who starts one
 * looks at all of them again before it sleeps, because the start clears the event.
 */
export interface LaterEvents extends Events {
  newLater(): number;
  /** Gives memory back once Windows does not write in it any more, which is after the end of its file. */
  giveBack(later: number, ...memory: readonly number[]): void;
}
export function isGoing(later: number): boolean { return mem.readU32(later) === IS_PENDING; }
export function hasFailed(later: number): boolean { return mem.readU32(later) !== 0; }
export function bytesOf(later: number): number { return mem.readUsize(later, 8); }
/** If what the call started ended well or goes on. */
export function hasStarted(result: number): boolean { return result !== 0 || lastError() === PENDING; }

export function newEvents(): LaterEvents {
  const event = mem.addr(newEvent(0, 0, 0, 0));
  if (event === 0) throw new Error("native-background: Windows gives no event (" + lastError() + ")");
  let left: readonly { later: number; memory: readonly number[] }[] = [];
  let sleeper: Worker<Wait, boolean> | undefined;
  return {
    newLater: (): number => {
      const at = take(LATER_BYTES);
      mem.writeUsize(at, 24, event);
      return at;
    },
    giveBack: (later: number, ...memory: readonly number[]): void => {
      const all = [...left, { later, memory }];
      left = all.filter((one) => isGoing(one.later));
      for (const one of all) {
        if (left.includes(one)) continue;
        for (const at of one.memory) free(at);
        free(one.later);
      }
    },
    happens: (ms: number | undefined): Promise<boolean> => {
      sleeper ??= worker(() => (wait: Wait): boolean => sleep(wait));
      return sleeper.send({ event, ms: ms ?? FOREVER });
    },
    poke: (): void => { set(event); },
    pause: (ms: number): void => { sleep({ event, ms }); },
  };
}
