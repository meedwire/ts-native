import { Date } from "native:date";
import { mem } from "native:mem";
import { setTimeout } from "native:timers";

export function pause(ms: number): Promise<void> { return new Promise((resolve) => { setTimeout(resolve, ms); }); }

// A part of a frame, and how many bytes go between two looks at the clock.
const TURN_MS = 4, STEP = 1 << 20;
/** The bytes at `from` in an array, a little in each turn. */
export async function broughtIn(from: number, length: number): Promise<Uint8Array> {
  const bytes = new Uint8Array(length);
  let done = 0, began = Date.now();
  while (done < length) {
    const until = Math.min(done + STEP, length);
    mem.copy(mem.addr(mem.bytes(bytes)) + done, from + done, until - done);
    done = until;
    if (done < length && Date.now() - began >= TURN_MS) {
      await pause(0);
      began = Date.now();
    }
  }
  return bytes;
}
