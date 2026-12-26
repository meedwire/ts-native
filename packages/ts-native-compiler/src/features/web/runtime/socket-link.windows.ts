/**
 * A WebSocket on Windows, whose protocol is WinHTTP's (winhttp.ts): this turns
 * what its threads post into the same events of socket-link.ts.
 */
import "native:string";
import { __ntsc_string_well_formed_utf8 } from "native:string";
import { __ntsc_array_push_native, __ntsc_string_byte_length_native, __ntsc_string_data_address_native } from "native:ts";
import { __ntsc_url_URL } from "native:url";
import { clearTimeout as __ntsc_web_link_clear, setTimeout as __ntsc_web_link_after } from "native:timers";
import type { NativeTimeout } from "native:timers";
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { __ntsc_web_Box } from "./box.ts";
import { __ntsc_web_hook_cookies_for, __ntsc_web_hook_cookies_keep } from "./cookie-hooks.ts";
import { WEB_DATA, WEB_END, WEB_ERROR, WEB_HEAD, WEB_WRITTEN } from "./records.ts";
import {
  __NTSC_WEB_LINK_BINARY, __NTSC_WEB_LINK_CLOSED, __NTSC_WEB_LINK_CLOSING, __NTSC_WEB_LINK_OPEN, __NTSC_WEB_LINK_TEXT, __NTSC_WEB_LINK_WRITTEN,
} from "./socket-events.ts";
import { __ntsc_web_join } from "./source.ts";
import { __ntsc_web_win_ask } from "./winhttp-open.ts";

const __ntsc_web_link_c = foreign.lib("c");
const __ntsc_web_link_stop = __ntsc_web_link_c.fn<(box: ptr) => void>("ntsc_web_win_stop");
const __ntsc_web_link_out = __ntsc_web_link_c.fn<(box: ptr, kind: u32, aux: i32, bytes: ptr, length: usize) => void>("ntsc_web_out");

const __NTSC_WEB_MESSAGE_LIMIT = 536870912;
/** Chrome's times: for the server's answer to a close, and then for the end of the connection. */
const __NTSC_WEB_CLOSE_WAIT = 60000;
const __NTSC_WEB_END_WAIT = 2000;
// WinHTTP's kinds of buffer: a message (or its last part), or a part; a text is 2 more. With this, a close and its code.
const __NTSC_WEB_WIN_TEXT = 2;
const __NTSC_WEB_WIN_CLOSING = 65536;
/** ERROR_WINHTTP_CONNECTION_ERROR: the connection ended, or was reset. */
const __NTSC_WEB_WIN_LOST = 12030;

class __NtscWebSocketBox extends __ntsc_web_Box {
  shut(address: number): void { __ntsc_web_link_stop(address); }
}

export class __ntsc_web_Link {
  box: __ntsc_web_Box;
  // What next() found.
  text: string;
  code: number;
  clean: boolean;
  /** It ended for something wrong, not only without the closing handshake. */
  failed: boolean;

  /** The address, for the cookies. */
  href: string;
  protocols: string[];
  protocol: string;
  connected: boolean;
  ended: boolean;
  /** Over on this side: the end comes at the next turn. */
  broken: boolean;
  /** The server went away without a word: it ends unclean, but nothing went wrong on this side. */
  lost: boolean;
  sentClose: boolean;
  gotClose: boolean;
  closeCode: number;
  closeReason: string;
  /** The sizes of the messages that are leaving; 0 for a close. */
  leaving: number[];
  waiting: NativeTimeout | null;
  /** The parts of a message. */
  parts: string[];
  size: number;

  constructor(url: __ntsc_url_URL, protocols: string[], wake: () => void) {
    this.box = new __NtscWebSocketBox(wake);
    this.text = "";
    this.code = 0;
    this.clean = false;
    this.failed = false;
    this.href = url.href;
    this.protocols = protocols;
    this.protocol = "";
    this.connected = false;
    this.ended = false;
    this.broken = false;
    this.lost = false;
    this.sentClose = false;
    this.gotClose = false;
    this.closeCode = 1006;
    this.closeReason = "";
    this.leaving = [];
    this.waiting = null;
    this.parts = [];
    this.size = 0;
    const headers = protocols.length > 0 ? ["Sec-WebSocket-Protocol", protocols.join(", ")] : [];
    const cookies = __ntsc_web_hook_cookies_for(url.href);
    if (cookies.byteLength > 0) {
      __ntsc_array_push_native(headers, "Cookie");
      __ntsc_array_push_native(headers, cookies);
    }
    try {
      __ntsc_web_win_ask(this.box.address, true, "GET", url, headers, 0, 0);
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
      if (this.broken) return this.end();
      const kind = this.box.next();
      if (kind === 0) return 0;
      const aux = this.box.aux;
      const bytes = this.box.take();
      if (kind === WEB_HEAD) this.answer(aux, bytes);
      else if (kind === WEB_WRITTEN) {
        const found = this.written(aux);
        if (found !== 0) return found;
      } else if (kind === WEB_DATA) {
        const found = this.gotClose ? 0 : this.part(aux, bytes);
        if (found !== 0) return found;
      } else if (kind === WEB_END) {
        this.gotClose = true;
        this.closeCode = aux;
        this.closeReason = bytes;
        if (this.sentClose) this.fail();
        else this.close(aux, "", __NTSC_WEB_END_WAIT);
        return __NTSC_WEB_LINK_CLOSING;
      } else if (kind === WEB_ERROR) {
        this.lost = this.connected && aux === __NTSC_WEB_WIN_LOST;
        this.broken = true;
      }
    }
    return 0;
  }

  /** There may be more to find: next() is called again in another turn. */
  again(): void {
    if (!this.ended) this.box.again();
  }

  /** The answer to the request. The rest of the handshake is WinHTTP's, but not which protocols were asked for. */
  answer(status: number, head: string): void {
    const fields = head.split("\0");
    let protocol: string | null = null;
    let index = 0;
    while (index + 1 < fields.length) {
      const name = fields[index]!.toLowerCase();
      if (name === "set-cookie") __ntsc_web_hook_cookies_keep(this.href, fields[index + 1]!);
      else if (name === "sec-websocket-protocol") protocol = protocol === null ? fields[index + 1]! : protocol + ", " + fields[index + 1]!;
      index += 2;
    }
    this.protocol = protocol === null ? "" : protocol;
    const agreed = this.protocols.length === 0 ? protocol === null : this.protocols.includes(this.protocol);
    if (status !== 101 || !agreed) this.broken = true;
  }

  /** The connection is ready (aux 1), or something left. */
  written(aux: number): number {
    if (aux === 1) {
      this.connected = true;
      this.text = this.protocol;
      return __NTSC_WEB_LINK_OPEN;
    }
    const size = this.leaving.length > 0 ? this.leaving[0]! : 0;
    this.leaving = this.leaving.slice(1);
    // The answer to the server's close left: nothing else is to come.
    if (this.gotClose && this.leaving.length === 0) this.broken = true;
    if (size === 0) return 0;
    this.code = size;
    return __NTSC_WEB_LINK_WRITTEN;
  }

  part(type: number, bytes: string): number {
    __ntsc_array_push_native(this.parts, bytes);
    this.size += bytes.byteLength;
    if (this.size > __NTSC_WEB_MESSAGE_LIMIT) {
      this.close(1009, "", __NTSC_WEB_END_WAIT);
      this.parts = [];
      this.size = 0;
      return 0;
    }
    if ((type & 1) !== 0) return 0;
    this.text = __ntsc_web_join(this.parts);
    this.parts = [];
    this.size = 0;
    if (type < __NTSC_WEB_WIN_TEXT) return __NTSC_WEB_LINK_BINARY;
    if (__ntsc_string_well_formed_utf8(this.text) !== this.text) {
      this.broken = true;
      return 0;
    }
    return __NTSC_WEB_LINK_TEXT;
  }

  end(): number {
    this.ended = true;
    this.wait(0);
    this.box.close();
    this.parts = [];
    this.clean = this.gotClose && this.sentClose;
    this.failed = !this.clean && !this.lost;
    this.code = this.gotClose ? this.closeCode : 1006;
    this.text = this.gotClose ? this.closeReason : "";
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

  // ---- what the program sends --------------------------------------------------

  write(aux: number, bytes: string, size: number): void {
    __ntsc_array_push_native(this.leaving, size);
    const length = __ntsc_string_byte_length_native(bytes);
    __ntsc_web_link_out(this.box.address, WEB_DATA, aux, length === 0 ? 0 : __ntsc_string_data_address_native(bytes), length);
  }

  send(binary: boolean, bytes: string): void {
    this.write(binary ? 0 : __NTSC_WEB_WIN_TEXT, bytes, bytes.byteLength);
  }

  /** Begins the closing handshake, or answers the server's; the code 1005 is none. */
  close(code: number, reason: string, time = __NTSC_WEB_CLOSE_WAIT): void {
    if (this.sentClose || this.ended) return;
    this.sentClose = true;
    this.write(__NTSC_WEB_WIN_CLOSING + code, reason, 0);
    this.wait(time);
  }
}
