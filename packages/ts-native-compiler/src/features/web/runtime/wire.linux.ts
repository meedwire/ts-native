/** The wire of a WebSocket on Linux, where no network client is sure to be installed: the program's own (own-wire.ts). */
import {
  __ntsc_web_own_wire_bits, __ntsc_web_own_wire_close, __ntsc_web_own_wire_open, __ntsc_web_own_wire_resume, __ntsc_web_own_wire_send,
} from "./own-wire.ts";

export function __ntsc_web_wire_open(box: number, host: string, port: string, secure: boolean): void {
  __ntsc_web_own_wire_open(box, host, port, secure);
}

export function __ntsc_web_wire_send(box: number, address: number, length: number): void {
  __ntsc_web_own_wire_send(box, address, length);
}

export function __ntsc_web_wire_resume(box: number): void {
  __ntsc_web_own_wire_resume(box);
}

export function __ntsc_web_wire_close(box: number): void {
  __ntsc_web_own_wire_close(box);
}

export function __ntsc_web_wire_bits(): number {
  return __ntsc_web_own_wire_bits();
}
