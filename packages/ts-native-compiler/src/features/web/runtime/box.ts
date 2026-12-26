/**
 * The program's side of a box (mailbox.ts): the timer that wakes the program
 * when a network thread posts, and the bytes of each record as a byte string.
 * The timer keeps the process alive while somebody waits for the network.
 */
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_string_data_address_native, __ntsc_string_from_bytes_native, __ntsc_string_seal_native } from "native:ts";
import { clearInterval as __ntsc_web_clear, setInterval as __ntsc_web_every } from "native:timers";
import type { NativeTimeout } from "native:timers";
import "./mailbox.ts";

const __ntsc_web_box_c = foreign.lib("c");
const __ntsc_web_box_new = __ntsc_web_box_c.fn<(timer: usize) => ptr>("ntsc_web_box_new");
const __ntsc_web_box_next = __ntsc_web_box_c.fn<(box: ptr) => u32>("ntsc_web_box_next");
const __ntsc_web_box_aux = __ntsc_web_box_c.fn<(box: ptr) => i32>("ntsc_web_box_aux");
const __ntsc_web_box_length = __ntsc_web_box_c.fn<(box: ptr) => usize>("ntsc_web_box_length");
const __ntsc_web_box_read = __ntsc_web_box_c.fn<(box: ptr, to: ptr) => u32>("ntsc_web_box_read");
const __ntsc_web_signal = __ntsc_web_box_c.fn<(timer: usize) => void>("ntsc_timer_signal");
const __ntsc_web_box_close = __ntsc_web_box_c.fn<(box: ptr) => void>("ntsc_web_box_close");

/** Its subclasses say what the transport does when the queue has room again and when the program is done. */
export class __ntsc_web_Box {
  /** 0 once closed. */
  address: number;
  aux: number;
  timer: NativeTimeout;

  constructor(wake: () => void) {
    // The time never comes; ntsc_timer_signal runs it.
    this.timer = __ntsc_web_every(wake, 2147483647);
    this.aux = 0;
    this.address = mem.addr(__ntsc_web_box_new(this.timer.id));
    if (this.address === 0) throw new RangeError("Array buffer allocation failed");
  }

  /** The next record's kind (records.ts), or 0; `aux` and take() have the rest. */
  next(): number {
    if (this.address === 0) return 0;
    const kind = __ntsc_web_box_next(this.address);
    if (kind !== 0) this.aux = __ntsc_web_box_aux(this.address);
    return kind;
  }

  /** The bytes of the record that next() took. */
  take(): string {
    const length = __ntsc_web_box_length(this.address);
    let bytes = "";
    let resume = 0;
    if (length === 0) {
      resume = __ntsc_web_box_read(this.address, 0);
    } else {
      bytes = __ntsc_string_from_bytes_native(0, length);
      resume = __ntsc_web_box_read(this.address, __ntsc_string_data_address_native(bytes));
      bytes = __ntsc_string_seal_native(bytes);
    }
    if (resume !== 0) this.resume(this.address);
    return bytes;
  }

  resume(_address: number): void {}
  shut(_address: number): void {}

  /** Comes back in a turn of its own, for what is still in the queue. */
  again(): void {
    if (this.address !== 0) __ntsc_web_signal(this.timer.id);
  }

  /** Whether the process waits for this box. */
  hold(waits: boolean): void {
    if (this.address === 0) return;
    if (waits) this.timer.ref();
    else this.timer.unref();
  }

  close(): void {
    if (this.address === 0) return;
    const address = this.address;
    this.address = 0;
    __ntsc_web_clear(this.timer);
    this.shut(address);
    __ntsc_web_box_close(address);
  }
}
