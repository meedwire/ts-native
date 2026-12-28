/**
 * The WebSocket protocol (RFC 6455) of a client over a wire (wire.*.ts): the
 * opening handshake, frames, pings and the closing handshake. websocket.ts has
 * the object of the program and its events.
 *
 * No extension is offered, so no message comes compressed.
 */
import "native:string";
import { __ntsc_string_well_formed_utf8 } from "native:string";
import {
  __ntsc_array_push_native, __ntsc_string_byte_at_native, __ntsc_string_byte_length_native, __ntsc_string_data_address_native,
  __ntsc_string_from_code_unit_native,
} from "native:ts";
import { __ntsc_url_URL } from "native:url";
import { clearTimeout as __ntsc_web_link_clear, setTimeout as __ntsc_web_link_after } from "native:timers";
import type { NativeTimeout } from "native:timers";
import { foreign } from "native:ffi";
import type { ptr, u32, usize } from "native:ffi";
import { __ntsc_web_Box } from "./box.ts";
import { __ntsc_web_hook_cookies_keep } from "./cookie-hooks.ts";
import { WEB_DATA, WEB_END, WEB_ERROR, WEB_HEAD, WEB_WRITTEN } from "./records.ts";
import { __ntsc_web_join, __ntsc_web_room, __ntsc_web_room_free } from "./source.ts";
import {
  __NTSC_WEB_LINK_BINARY, __NTSC_WEB_LINK_CLOSED, __NTSC_WEB_LINK_CLOSING, __NTSC_WEB_LINK_OPEN, __NTSC_WEB_LINK_TEXT, __NTSC_WEB_LINK_WRITTEN,
} from "./socket-events.ts";
import { __ntsc_web_socket_cookies } from "./socket-headers.ts";
import { __ntsc_web_accept, __ntsc_web_base64 } from "./socket-accept.ts";
import { __ntsc_web_wire_bits, __ntsc_web_wire_close, __ntsc_web_wire_open, __ntsc_web_wire_resume, __ntsc_web_wire_send } from "./wire.ts";
import "./websocket-frame.ts";

const __ntsc_web_frame = foreign.lib("c").fn<(to: ptr, opcode: u32, mask: u32, from: ptr, length: usize) => usize>("ntsc_web_frame");

const __NTSC_WEB_OP_MORE = 0;
const __NTSC_WEB_OP_TEXT = 1;
const __NTSC_WEB_OP_CLOSE = 8;
const __NTSC_WEB_OP_PING = 9;
const __NTSC_WEB_OP_PONG = 10;

const __NTSC_WEB_HEAD_LIMIT = 65536;
const __NTSC_WEB_MESSAGE_LIMIT = 536870912;
/** Chrome's times: for the server's answer to a close, and then for the end of the connection. */
const __NTSC_WEB_CLOSE_WAIT = 60000;
const __NTSC_WEB_END_WAIT = 2000;

class __NtscWebWireBox extends __ntsc_web_Box {
  resume(address: number): void { __ntsc_web_wire_resume(address); }
  shut(address: number): void { __ntsc_web_wire_close(address); }
}

function __ntsc_web_random_bytes(count: number): string {
  let bytes = "";
  while (bytes.byteLength < count) {
    const bits = __ntsc_web_wire_bits();
    bytes = bytes + __ntsc_string_from_code_unit_native(bits & 255) + __ntsc_string_from_code_unit_native((bits >>> 8) & 255);
  }
  return bytes;
}

/** The token is in the comma-separated list, in any case. */
function __ntsc_web_has_token(list: string, token: string): boolean {
  const parts = list.toLowerCase().split(",");
  let index = 0;
  while (index < parts.length) {
    if (parts[index]!.trim() === token) return true;
    index += 1;
  }
  return false;
}

export class __ntsc_web_Link {
  box: __ntsc_web_Box;
  // What next() found.
  text: string;
  code: number;
  clean: boolean;
  /** It ended for something wrong, not only without the closing handshake. */
  failed: boolean;

  url: __ntsc_url_URL;
  protocols: string[];
  /** What the program sends with the handshake: names and values, one after the other. */
  headers: string[];
  key: string;
  connected: boolean;
  ended: boolean;
  /** Failed on this side: the end comes at the next turn. */
  broken: boolean;
  /** The server broke the protocol: the connection ends when the close that says so has left. */
  refused: boolean;
  sentClose: boolean;
  gotClose: boolean;
  closeCode: number;
  closeReason: string;
  /** The sizes of the messages of the frames that are leaving; 0 for a frame that is not a message. */
  leaving: number[];
  waiting: NativeTimeout | null;

  /** Bytes that came, read up to `at`. */
  chunk: string;
  at: number;
  /** The start of something not whole yet: the handshake, or the header of a frame. */
  head: string;
  opcode: number;
  final: boolean;
  /** Bytes of the frame still to come; -1 while its header does. */
  left: number;
  frame: string[];
  /** The message of several frames: its opcode (0: none) and what came of it. */
  kind: number;
  parts: string[];
  size: number;

  constructor(url: __ntsc_url_URL, protocols: string[], headers: string[], wake: () => void) {
    this.box = new __NtscWebWireBox(wake);
    this.text = "";
    this.code = 0;
    this.clean = false;
    this.failed = false;
    this.url = url;
    this.protocols = protocols;
    this.headers = headers;
    this.key = "";
    this.connected = false;
    this.ended = false;
    this.broken = false;
    this.refused = false;
    this.sentClose = false;
    this.gotClose = false;
    this.closeCode = 1006;
    this.closeReason = "";
    this.leaving = [];
    this.waiting = null;
    this.chunk = "";
    this.at = 0;
    this.head = "";
    this.opcode = 0;
    this.final = false;
    this.left = -1;
    this.frame = [];
    this.kind = 0;
    this.parts = [];
    this.size = 0;
    const secure = url.protocol === "wss:";
    const host = url.hostname;
    try {
      __ntsc_web_wire_open(this.box.address, host.startsWith("[") ? host.slice(1, host.length - 1) : host,
        url.port.length > 0 ? url.port : secure ? "443" : "80", secure);
    } catch {
      this.fail();
    }
  }

  /** The connection failed: no more comes from it, and its end is told in a turn of its own. */
  fail(): void {
    if (this.ended || this.broken) return;
    this.broken = true;
    this.box.again();
  }

  /** The next thing that happened, or 0. One at a time, so that each event has a turn of its own. */
  next(): number {
    while (!this.ended) {
      if (this.broken) {
        this.failed = !(this.gotClose && this.sentClose);
        return this.end();
      }
      if (this.at < this.chunk.byteLength) {
        const found = this.connected ? this.read() : this.shake();
        if (found !== 0) return found;
        continue;
      }
      const kind = this.box.next();
      if (kind === 0) return 0;
      const bytes = this.box.take();
      if (kind === WEB_HEAD) this.ask();
      else if (kind === WEB_DATA) {
        // After the closing handshake nothing the server says counts.
        this.chunk = this.gotClose || this.refused ? "" : bytes;
        this.at = 0;
      } else if (kind === WEB_WRITTEN) {
        const size = this.leaving.length > 0 ? this.leaving[0]! : 0;
        this.leaving = this.leaving.slice(1);
        if (this.refused && this.leaving.length === 0) {
          this.failed = true;
          return this.end();
        }
        if (size > 0) {
          this.code = size;
          return __NTSC_WEB_LINK_WRITTEN;
        }
      } else if (kind === WEB_END || kind === WEB_ERROR) {
        this.failed = !this.connected || this.refused || (kind === WEB_ERROR && !(this.gotClose && this.sentClose));
        return this.end();
      }
    }
    return 0;
  }

  /** There may be more to find: next() is called again in another turn. */
  again(): void {
    if (!this.ended) this.box.again();
  }

  end(): number {
    this.ended = true;
    this.wait(0);
    this.box.close();
    this.chunk = "";
    this.at = 0;
    this.frame = [];
    this.parts = [];
    this.clean = this.gotClose && this.sentClose;
    if (this.gotClose) {
      this.code = this.closeCode;
      this.text = this.closeReason;
    } else {
      this.code = 1006;
      this.text = "";
    }
    return __NTSC_WEB_LINK_CLOSED;
  }

  /** Gives up on the server after `time`; 0 gives up on giving up. */
  wait(time: number): void {
    if (this.waiting !== null) __ntsc_web_link_clear(this.waiting);
    this.waiting = null;
    if (time > 0) {
      this.waiting = __ntsc_web_link_after((): void => {
        this.waiting = null;
        this.fail();
      }, time);
    }
  }

  // ---- the opening handshake --------------------------------------------------

  ask(): void {
    this.key = __ntsc_web_base64(__ntsc_web_random_bytes(16));
    const url = this.url;
    let lines = "GET " + url.pathname + url.search + " HTTP/1.1\r\nHost: " + url.host +
      "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: " + this.key + "\r\nSec-WebSocket-Version: 13\r\n";
    if (this.protocols.length > 0) lines = lines + "Sec-WebSocket-Protocol: " + this.protocols.join(", ") + "\r\n";
    const headers = __ntsc_web_socket_cookies(this.headers, url.href);
    let index = 0;
    while (index + 1 < headers.length) {
      lines = lines + headers[index]! + ": " + headers[index + 1]! + "\r\n";
      index += 2;
    }
    this.write(lines + "\r\n", 0);
  }

  shake(): number {
    this.head = this.head + this.chunk;
    this.chunk = "";
    this.at = 0;
    const end = this.head.byteIndexOf("\r\n\r\n");
    if (end < 0) {
      if (this.head.byteLength > __NTSC_WEB_HEAD_LIMIT) this.broken = true;
      return 0;
    }
    const lines = this.head.byteSlice(0, end).split("\r\n");
    this.chunk = this.head.byteSlice(end + 4);
    this.head = "";
    let upgrade = "";
    let connection = "";
    let accept = "";
    let extensions = "";
    let protocol: string | null = null;
    let index = 1;
    while (index < lines.length) {
      const line = lines[index]!;
      const colon = line.byteIndexOf(":");
      const name = line.byteSlice(0, Math.max(colon, 0)).toLowerCase();
      const value = line.byteSlice(colon + 1).trim();
      if (name === "upgrade") upgrade = value;
      else if (name === "connection") connection = connection + "," + value;
      else if (name === "sec-websocket-accept") accept = value;
      else if (name === "sec-websocket-extensions") extensions = extensions + value;
      else if (name === "sec-websocket-protocol") protocol = protocol === null ? value : protocol + ", " + value;
      else if (name === "set-cookie") __ntsc_web_hook_cookies_keep(this.url.href, value);
      index += 1;
    }
    const status = lines[0]!;
    const chosen = protocol === null ? "" : protocol;
    // One of those that were asked for, and one is needed when some were (the standard, not the RFC, asks for this).
    const agreed = this.protocols.length === 0 ? protocol === null : this.protocols.includes(chosen);
    if (!status.startsWith("HTTP/1.1 101") || upgrade.toLowerCase() !== "websocket" || !__ntsc_web_has_token(connection, "upgrade") ||
      accept !== __ntsc_web_accept(this.key) || extensions.byteLength > 0 || !agreed) {
      this.broken = true;
      return 0;
    }
    this.connected = true;
    this.text = chosen;
    return __NTSC_WEB_LINK_OPEN;
  }

  // ---- frames ------------------------------------------------------------------

  /** Reads what is in the chunk up to the first thing to tell. */
  read(): number {
    if (this.left < 0) {
      this.header();
      if (this.left !== 0) return 0;
    } else {
      const end = Math.min(this.chunk.byteLength, this.at + this.left);
      __ntsc_array_push_native(this.frame, this.chunk.byteSlice(this.at, end));
      this.left -= end - this.at;
      this.at = end;
    }
    if (this.left > 0) return 0;
    const bytes = __ntsc_web_join(this.frame);
    this.frame = [];
    this.left = -1;
    return this.opcode >= __NTSC_WEB_OP_CLOSE ? this.control(bytes) : this.message(bytes);
  }

  /** Takes the header of a frame as far as the chunk goes; `left` says when it is whole. */
  header(): void {
    while (true) {
      const head = this.head;
      const have = head.byteLength;
      let need = 2;
      if (have >= 2) {
        const short = __ntsc_string_byte_at_native(head, 1) & 127;
        need = short === 126 ? 4 : short === 127 ? 10 : 2;
      }
      if (have >= 2 && have === need) break;
      if (this.at >= this.chunk.byteLength) return;
      const end = Math.min(this.chunk.byteLength, this.at + need - have);
      this.head = head + this.chunk.byteSlice(this.at, end);
      this.at = end;
    }
    const head = this.head;
    this.head = "";
    const first = __ntsc_string_byte_at_native(head, 0);
    const second = __ntsc_string_byte_at_native(head, 1);
    let length = second & 127;
    if (length > 125) {
      length = 0;
      let index = 2;
      while (index < head.byteLength) {
        length = length * 256 + __ntsc_string_byte_at_native(head, index);
        index += 1;
      }
    }
    this.final = first >= 128;
    this.opcode = first & 15;
    const control = this.opcode >= __NTSC_WEB_OP_CLOSE;
    const known = this.opcode <= 2 || (control && this.opcode <= __NTSC_WEB_OP_PONG);
    // A server's frame is not masked and, with no extension, has no reserved bit.
    if (!known || (first & 112) !== 0 || second >= 128 || (control && (!this.final || length > 125)) ||
      (!control && (this.opcode === __NTSC_WEB_OP_MORE) !== (this.kind !== 0))) {
      this.refuse(1002);
      return;
    }
    if (!control && this.size + length > __NTSC_WEB_MESSAGE_LIMIT) {
      this.refuse(1009);
      return;
    }
    this.left = length;
  }

  message(bytes: string): number {
    if (this.opcode !== __NTSC_WEB_OP_MORE) this.kind = this.opcode;
    __ntsc_array_push_native(this.parts, bytes);
    this.size += bytes.byteLength;
    if (!this.final) return 0;
    const kind = this.kind;
    this.text = __ntsc_web_join(this.parts);
    this.kind = 0;
    this.parts = [];
    this.size = 0;
    if (kind !== __NTSC_WEB_OP_TEXT) return __NTSC_WEB_LINK_BINARY;
    if (__ntsc_string_well_formed_utf8(this.text) !== this.text) {
      this.refuse(1007);
      return 0;
    }
    return __NTSC_WEB_LINK_TEXT;
  }

  control(bytes: string): number {
    if (this.opcode === __NTSC_WEB_OP_PING && !this.sentClose) this.frameOut(__NTSC_WEB_OP_PONG, bytes, 0);
    if (this.opcode !== __NTSC_WEB_OP_CLOSE) return 0;
    let code = 1005;
    if (bytes.byteLength > 0) {
      code = bytes.byteLength === 1 ? 0 : __ntsc_string_byte_at_native(bytes, 0) * 256 + __ntsc_string_byte_at_native(bytes, 1);
      const real = (code >= 1000 && code <= 1014 && code !== 1004 && code !== 1005 && code !== 1006) || (code >= 3000 && code <= 4999);
      if (!real) {
        this.refuse(1002);
        return 0;
      }
      const reason = bytes.byteSlice(2);
      if (__ntsc_string_well_formed_utf8(reason) !== reason) {
        this.refuse(1007);
        return 0;
      }
      this.closeReason = reason;
    }
    this.closeCode = code;
    this.gotClose = true;
    this.chunk = "";
    this.at = 0;
    if (!this.sentClose) {
      this.sentClose = true;
      this.frameOut(__NTSC_WEB_OP_CLOSE, bytes.byteSlice(0, 2), 0);
    }
    // The server is the one that ends the connection.
    this.wait(__NTSC_WEB_END_WAIT);
    return __NTSC_WEB_LINK_CLOSING;
  }

  refuse(code: number): void {
    this.refused = true;
    this.chunk = "";
    this.at = 0;
    if (this.sentClose) {
      this.broken = true;
      return;
    }
    this.close(code, "");
    this.wait(__NTSC_WEB_END_WAIT);
  }

  // ---- what the program sends --------------------------------------------------

  write(bytes: string, size: number): void {
    __ntsc_array_push_native(this.leaving, size);
    __ntsc_web_wire_send(this.box.address, __ntsc_string_data_address_native(bytes), __ntsc_string_byte_length_native(bytes));
  }

  frameOut(opcode: number, bytes: string, size: number): void {
    const length = __ntsc_string_byte_length_native(bytes);
    const room = __ntsc_web_room(length + 14);
    if (room === 0) throw new RangeError("Array buffer allocation failed");
    __ntsc_array_push_native(this.leaving, size);
    const total = __ntsc_web_frame(room, opcode, __ntsc_web_wire_bits(), length === 0 ? 0 : __ntsc_string_data_address_native(bytes), length);
    __ntsc_web_wire_send(this.box.address, room, total);
    __ntsc_web_room_free(room, length + 14);
  }

  send(binary: boolean, bytes: string): void {
    this.frameOut(binary ? 2 : 1, bytes, bytes.byteLength);
  }

  /** Begins the closing handshake; the code 1005 is none. */
  close(code: number, reason: string): void {
    if (this.sentClose || this.ended) return;
    this.sentClose = true;
    this.frameOut(__NTSC_WEB_OP_CLOSE, code === 1005 ? "" :
      __ntsc_string_from_code_unit_native(code >> 8) + __ntsc_string_from_code_unit_native(code & 255) + reason, 0);
    this.wait(__NTSC_WEB_CLOSE_WAIT);
  }
}
