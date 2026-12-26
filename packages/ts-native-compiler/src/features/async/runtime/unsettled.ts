/** The end of a program whose module waits for a promise that nothing settles (`pipeline/module-await.ts`). */
import { foreign } from "native:ffi";
import type { i32, isize, usize, utf8 } from "native:ffi";

const __ntsc_unsettled_c = foreign.lib("c");
const __ntsc_unsettled_write = __ntsc_unsettled_c.fn<(fd: i32, text: utf8, length: usize) => isize>("write");
const __ntsc_unsettled_exit = __ntsc_unsettled_c.fn<(code: i32) => void>("exit");

/** Exit code 13, as Node: with 0, what was after the `await` and did not run would look done. */
export function __ntsc_async_unsettled(): void {
  const text = "Warning: Detected unsettled top-level await\n";
  __ntsc_unsettled_write(2, text, text.length);
  __ntsc_unsettled_exit(13);
}
