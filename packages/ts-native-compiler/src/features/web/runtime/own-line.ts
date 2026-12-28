/**
 * What the client of its own (own-http.ts, own-wire.ts) has under it: a
 * connection of native:net, or of native:tls with the certificate always
 * checked, and the way from the address of a box to its object. For systems
 * where a program cannot count on a network client being installed (Linux).
 */
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { __ntsc_net_Socket, __ntsc_net_isIP } from "native:net";
import { clearTimeout as __ntsc_web_own_clear, setTimeout as __ntsc_web_own_after } from "native:timers";
import type { NativeTimeout } from "native:timers";
import { __ntsc_tls_TLSSocket, __ntsc_tls_connect } from "native:tls";
import { __ntsc_array_push_native, __ntsc_string_byte_length_native, __ntsc_string_data_address_native } from "native:ts";
import "./own-post.ts";

const __ntsc_web_own_c = foreign.lib("c");
export const __ntsc_web_own_post = __ntsc_web_own_c.fn<(box: ptr, kind: u32, aux: i32, bytes: ptr, length: usize) => u32>("ntsc_web_own_post");
const __ntsc_web_own_word = __ntsc_web_own_c.fn<(box: ptr, word: usize) => usize>("ntsc_web_box_own");
const __ntsc_web_own_set_word = __ntsc_web_own_c.fn<(box: ptr, word: usize, value: usize) => void>("ntsc_web_box_set_own");

/** Node's time for a connection to open. */
const __NTSC_WEB_OWN_CONNECT = 10000;

export function __ntsc_web_own_say(box: number, kind: number, aux: number, bytes: string): void {
  __ntsc_web_own_post(box, kind, aux, __ntsc_string_data_address_native(bytes), __ntsc_string_byte_length_native(bytes));
}

/** Whose each box is: the box keeps the place in the list. */
export class __ntsc_web_OwnPlaces<T> {
  list: (T | null)[];
  free: number[];

  constructor() {
    this.list = [];
    this.free = [];
  }

  put(box: number, value: T): void {
    const place = this.free.pop();
    if (place === undefined) {
      __ntsc_array_push_native(this.list, value);
      __ntsc_web_own_set_word(box, 0, this.list.length);
    } else {
      this.list[place] = value;
      __ntsc_web_own_set_word(box, 0, place + 1);
    }
  }

  of(box: number): T | null {
    const place = __ntsc_web_own_word(box, 0);
    return place === 0 ? null : this.list[place - 1]!;
  }

  drop(box: number): void {
    const place = __ntsc_web_own_word(box, 0);
    if (place === 0) return;
    __ntsc_web_own_set_word(box, 0, 0);
    this.list[place - 1] = null;
    __ntsc_array_push_native(this.free, place - 1);
  }
}

/** A connection that opens by itself. Its subclasses say what is done with what happens; nothing does after drop(). */
export class __ntsc_web_OwnLine {
  socket: __ntsc_net_Socket;
  ready: boolean;
  /** lost() was told, or drop() was called. */
  over: boolean;
  opening: NativeTimeout | null;

  constructor(host: string, port: number, secure: boolean) {
    this.ready = false;
    this.over = false;
    const opened = (): void => {
      this.settle();
      if (this.over) return;
      this.ready = true;
      this.opened();
    };
    let socket: __ntsc_net_Socket;
    if (secure) {
      const named = __ntsc_net_isIP(host) === 0;
      const tls: __ntsc_tls_TLSSocket = __ntsc_tls_connect({
        host, port, servername: named ? host : undefined, ALPNProtocols: ["http/1.1"], rejectUnauthorized: true, __ntsc_store: "network",
      });
      if (tls.__ntsc_net !== null) tls.__ntsc_net.setNoDelay(true);
      tls.once("secureConnect", opened);
      socket = tls;
    } else {
      socket = new __ntsc_net_Socket();
      socket.setNoDelay(true);
      socket.once("connect", opened);
      socket.connect({ host, port });
    }
    socket.on("data", (chunk: unknown): void => { if (!this.over && chunk instanceof Uint8Array) this.came(chunk); });
    socket.on("end", (): void => { this.lose(null); });
    socket.on("error", (error: unknown): void => { this.lose(error instanceof Error ? error : new Error("" + error)); });
    socket.on("close", (): void => { this.lose(null); });
    this.socket = socket;
    this.opening = __ntsc_web_own_after((): void => {
      this.opening = null;
      this.lose(new Error("Connect Timeout Error (" + host + ":" + port + ", timeout: " + __NTSC_WEB_OWN_CONNECT + "ms)"));
      this.socket.destroy();
    }, __NTSC_WEB_OWN_CONNECT);
    this.opening.unref();
  }

  opened(): void {}
  came(_chunk: Uint8Array): void {}
  /** `error` is null when the other side ended the connection. */
  lost(_error: Error | null): void {}

  settle(): void {
    if (this.opening !== null) __ntsc_web_own_clear(this.opening);
    this.opening = null;
  }

  lose(error: Error | null): void {
    this.settle();
    if (this.over) return;
    this.over = true;
    this.lost(error);
  }

  drop(): void {
    this.settle();
    this.over = true;
    this.socket.destroy();
  }
}
