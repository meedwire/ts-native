/** The wire of a WebSocket (wire.ts) over a connection of the program's own. */
import { __ntsc_buffer_from_native, __ntsc_buffer_view_address } from "native:buffer";
import { Bytes } from "../../tls/runtime/core/bytes";
import { fillRandom } from "../../tls/runtime/core/random";
import { __ntsc_web_OwnLine, __ntsc_web_OwnPlaces, __ntsc_web_own_post, __ntsc_web_own_say } from "./own-line.ts";
import { WEB_DATA, WEB_END, WEB_ERROR, WEB_HEAD, WEB_WRITTEN } from "./records.ts";

const __ntsc_web_own_wires = new __ntsc_web_OwnPlaces<__NtscWebOwnWire>();

class __NtscWebOwnWire extends __ntsc_web_OwnLine {
  /** 0 once the program closed it. */
  box: number;

  constructor(box: number, host: string, port: number, secure: boolean) {
    super(host, port, secure);
    this.box = box;
  }

  opened(): void {
    __ntsc_web_own_say(this.box, WEB_HEAD, 0, "");
  }

  came(chunk: Uint8Array): void {
    if (__ntsc_web_own_post(this.box, WEB_DATA, 0, __ntsc_buffer_view_address(chunk), chunk.length) !== 0) this.socket.pause();
  }

  // What the program still has to send may go after the other side's end: only close() ends the connection.
  lost(error: Error | null): void {
    if (error === null) __ntsc_web_own_say(this.box, WEB_END, 0, "");
    else __ntsc_web_own_say(this.box, WEB_ERROR, 0, error.message);
  }

  send(address: number, length: number): void {
    this.socket.write(__ntsc_buffer_from_native(address, length), (error?: unknown): void => {
      if (this.box !== 0 && (error === undefined || error === null)) __ntsc_web_own_say(this.box, WEB_WRITTEN, 0, "");
    });
  }
}

export function __ntsc_web_own_wire_open(box: number, host: string, port: string, secure: boolean): void {
  __ntsc_web_own_wires.put(box, new __NtscWebOwnWire(box, host, Number(port), secure));
}

export function __ntsc_web_own_wire_send(box: number, address: number, length: number): void {
  const wire = __ntsc_web_own_wires.of(box);
  if (wire !== null) wire.send(address, length);
}

export function __ntsc_web_own_wire_resume(box: number): void {
  const wire = __ntsc_web_own_wires.of(box);
  if (wire !== null) wire.socket.resume();
}

export function __ntsc_web_own_wire_close(box: number): void {
  const wire = __ntsc_web_own_wires.of(box);
  if (wire === null) return;
  __ntsc_web_own_wires.drop(box);
  wire.box = 0;
  wire.drop();
}

const __ntsc_web_own_random = new Bytes(4);

/** 32 bits that nobody can guess (RFC 6455, 10.3). */
export function __ntsc_web_own_wire_bits(): number {
  const bytes = __ntsc_web_own_random;
  fillRandom(bytes, 4);
  return bytes.at(0) + bytes.at(1) * 256 + bytes.at(2) * 65536 + bytes.at(3) * 16777216;
}
