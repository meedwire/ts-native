/**
 * fetch() of the Fetch standard over the system's HTTP client (transport.*.ts):
 * the redirects, the abort and the pace of the body are here, the connection
 * and the certificates are the system's.
 *
 * CORS, referrer policy, cache mode and integrity belong to a page and are not
 * options of this fetch. A program has no origin, so every address is another
 * one: only `credentials: "include"` uses the cookies of cookies.ts.
 */
import "native:string";
import { __ntsc_array_push_native, __ntsc_string_byte_length_native, __ntsc_string_data_address_native } from "native:ts";
import { __ntsc_url_URL } from "native:url";
import { __NTSC_WEB_GUARD_IMMUTABLE } from "./headers.ts";
import { __ntsc_web_Box } from "./box.ts";
import { __ntsc_web_hook_cookies_for, __ntsc_web_hook_cookies_keep } from "./cookie-hooks.ts";
import { __ntsc_web_type_error } from "./errors.ts";
import { WEB_DATA, WEB_END, WEB_ERROR, WEB_HEAD } from "./records.ts";
import { __ntsc_web_Request, __ntsc_web_hook_on_abort, __ntsc_web_hook_signal_reason, __ntsc_web_hook_signal_state } from "./request.ts";
import { __ntsc_web_Response } from "./response.ts";
import { __ntsc_web_Source } from "./source.ts";
import {
  __ntsc_web_transport_close, __ntsc_web_transport_cookies, __ntsc_web_transport_hold, __ntsc_web_transport_open, __ntsc_web_transport_resume,
} from "./transport.ts";

/** What comes ahead of the reader; above it the transport is told to stop. */
const __NTSC_WEB_AHEAD = 1048576;
const __NTSC_WEB_REDIRECTS = 20;

/** Node's shape of a network failure: what went wrong is the cause. */
function __ntsc_web_failure(cause: Error): TypeError {
  return __ntsc_web_type_error("fetch failed", cause);
}

class __NtscWebHttpBox extends __ntsc_web_Box {
  resume(address: number): void { __ntsc_web_transport_resume(address); }
  shut(address: number): void { __ntsc_web_transport_close(address); }
  hold(waits: boolean): void {
    super.hold(waits);
    if (this.address !== 0) __ntsc_web_transport_hold(this.address, waits);
  }
}

export class __ntsc_web_Exchange {
  request: __ntsc_web_Request;
  method: string;
  url: string;
  /** Pairs of name and value. */
  headers: string[];
  bytes: string;
  hasBody: boolean;
  redirects: number;
  box: __ntsc_web_Box | null;
  source: __ntsc_web_Source | null;
  resolve: (response: __ntsc_web_Response) => void;
  reject: (reason: unknown) => void;
  removeAbort: (() => void) | null;
  ended: boolean;
  /** pump() is running: what a reader asks for in the middle of it, its loop gives. */
  pumping: boolean;

  constructor(request: __ntsc_web_Request, resolve: (response: __ntsc_web_Response) => void, reject: (reason: unknown) => void) {
    this.request = request;
    this.method = request.__ntsc_method;
    this.url = request.__ntsc_url;
    this.headers = [];
    this.bytes = "";
    this.hasBody = false;
    this.redirects = 0;
    this.box = null;
    this.source = null;
    this.resolve = resolve;
    this.reject = reject;
    this.removeAbort = null;
    this.ended = false;
    this.pumping = false;
  }

  start(): void {
    const signal = this.request.__ntsc_signal;
    if (signal !== null) {
      if (__ntsc_web_hook_signal_state(signal) > 0) {
        this.fail(__ntsc_web_hook_signal_reason(signal));
        return;
      }
      this.removeAbort = __ntsc_web_hook_on_abort(signal, (): void => { this.fail(__ntsc_web_hook_signal_reason(signal)); });
    }
    const entries = this.request.__ntsc_headers.entries();
    let index = 0;
    while (index < entries.length) {
      const entry = entries[index]!;
      __ntsc_array_push_native(this.headers, entry[0]);
      __ntsc_array_push_native(this.headers, entry[1]);
      index += 1;
    }
    const body = this.request.__ntsc_source;
    if (body === null) {
      this.send();
      return;
    }
    this.hasBody = true;
    this.request.__ntsc_take().then((bytes): void => {
      this.bytes = bytes;
      if (!this.ended) this.send();
    }, (error): void => { this.fail(error); });
  }

  send(): void {
    if (!this.url.startsWith("http://") && !this.url.startsWith("https://")) {
      this.fail(__ntsc_web_failure(new Error("unknown scheme")));
      return;
    }
    const box = new __NtscWebHttpBox((): void => { this.pump(); });
    this.box = box;
    const hash = this.url.byteIndexOf("#");
    try {
      __ntsc_web_transport_open(box.address, this.method, hash < 0 ? this.url : this.url.byteSlice(0, hash), this.outgoing(), this.hasBody
        ? { address: __ntsc_string_data_address_native(this.bytes), length: __ntsc_string_byte_length_native(this.bytes) }
        : null);
    } catch (error) {
      this.fail(__ntsc_web_failure(error instanceof Error ? error : new Error("" + error)));
    }
  }

  /** The headers of this hop: the jar's cookies come after the ones the program wrote. */
  outgoing(): string[] {
    if (this.request.__ntsc_credentials !== "include") return this.headers;
    let line = __ntsc_web_hook_cookies_for(this.url);
    if (line.byteLength === 0) return this.headers;
    const headers: string[] = [];
    let index = 0;
    while (index + 1 < this.headers.length) {
      if (this.headers[index] === "cookie") line = this.headers[index + 1]! + "; " + line;
      else {
        __ntsc_array_push_native(headers, this.headers[index]!);
        __ntsc_array_push_native(headers, this.headers[index + 1]!);
      }
      index += 2;
    }
    __ntsc_array_push_native(headers, "cookie");
    __ntsc_array_push_native(headers, line);
    return headers;
  }

  /** Nothing more comes from the network. */
  finish(): void {
    this.ended = true;
    if (this.box !== null) this.box.close();
    this.box = null;
    if (this.removeAbort !== null) this.removeAbort();
    this.removeAbort = null;
  }

  fail(error: unknown): void {
    if (this.ended) return;
    this.finish();
    if (this.source === null) this.reject(error);
    else this.source.fail(error);
  }

  /** Takes what the network thread left, as far as the reader wants. */
  pump(): void {
    if (this.pumping) return;
    this.pumping = true;
    while (this.box !== null) {
      const source = this.source;
      if (source !== null && source.buffered >= __NTSC_WEB_AHEAD && source.waiter === null) break;
      const box = this.box;
      const kind = box.next();
      if (kind === 0) break;
      const code = box.aux;
      const bytes = box.take();
      if (kind === WEB_HEAD) this.head(code, bytes);
      else if (kind === WEB_DATA && source !== null) source.push(bytes);
      else if (kind === WEB_END) {
        this.finish();
        if (source !== null) source.end();
      } else if (kind === WEB_ERROR) {
        this.fail(__ntsc_web_failure(new Error(bytes.byteLength > 0 ? bytes : "network error " + code)));
      }
    }
    this.pumping = false;
    // A body nobody reads does not hold the process.
    if (this.box !== null) this.box.hold(this.source === null || this.source.waiter !== null);
  }

  /** The status and the headers of an answer. */
  head(status: number, bytes: string): void {
    const keeps = this.request.__ntsc_credentials === "include";
    const names: string[] = [];
    const values: string[] = [];
    let at = 0;
    while (at < bytes.byteLength) {
      const middle = bytes.byteIndexOf("\0", at);
      if (middle < 0) break;
      let end = bytes.byteIndexOf("\0", middle + 1);
      if (end < 0) end = bytes.byteLength;
      const name = bytes.byteSlice(at, middle).toLowerCase();
      const value = bytes.byteSlice(middle + 1, end);
      if (name === "set-cookie") {
        const cookies = __ntsc_web_transport_cookies(value);
        let index = 0;
        while (index < cookies.length) {
          __ntsc_array_push_native(names, name);
          __ntsc_array_push_native(values, cookies[index]!);
          if (keeps) __ntsc_web_hook_cookies_keep(this.url, cookies[index]!);
          index += 1;
        }
      } else {
        __ntsc_array_push_native(names, name);
        __ntsc_array_push_native(values, value);
      }
      at = end + 1;
    }
    let location: string | null = null;
    let index = 0;
    while (index < names.length) {
      if (names[index] === "location") location = values[index]!;
      index += 1;
    }
    const redirects = status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
    if (redirects && this.request.__ntsc_redirect === "error") {
      this.fail(__ntsc_web_failure(new Error("unexpected redirect")));
      return;
    }
    if (redirects && location !== null && this.request.__ntsc_redirect === "follow") {
      this.redirect(status, location);
      return;
    }

    const response = new __ntsc_web_Response();
    response.__ntsc_status = status;
    response.__ntsc_type = "basic";
    response.__ntsc_url = this.url.byteIndexOf("#") < 0 ? this.url : this.url.byteSlice(0, this.url.byteIndexOf("#"));
    response.__ntsc_redirected = this.redirects > 0;
    response.__ntsc_headers.__ntsc_names = names;
    response.__ntsc_headers.__ntsc_values = values;
    response.__ntsc_headers.__ntsc_guard = __NTSC_WEB_GUARD_IMMUTABLE;
    const source = new __ntsc_web_Source();
    source.onPull = (): void => { this.pump(); };
    source.onCancel = (): void => { if (!this.ended) this.finish(); };
    this.source = source;
    if (this.method !== "HEAD" && status !== 204 && status !== 205 && status !== 304) response.__ntsc_source = source;
    this.resolve(response);
  }

  redirect(status: number, location: string): void {
    const from = new __ntsc_url_URL(this.url);
    let to: __ntsc_url_URL;
    try {
      to = new __ntsc_url_URL(location, from);
    } catch (error) {
      this.fail(__ntsc_web_failure(error instanceof Error ? error : new Error("" + error)));
      return;
    }
    if (this.redirects === __NTSC_WEB_REDIRECTS) {
      this.fail(__ntsc_web_failure(new Error("redirect count exceeded")));
      return;
    }
    this.redirects += 1;
    if (this.box !== null) this.box.close();
    this.box = null;
    // The fragment of the first address stays when the new one has none.
    this.url = to.hash.length === 0 && from.hash.length > 0 ? to.href + from.hash : to.href;
    const toGet = ((status === 301 || status === 302) && this.method === "POST") ||
      (status === 303 && this.method !== "GET" && this.method !== "HEAD");
    if (toGet) {
      this.method = "GET";
      this.bytes = "";
      this.hasBody = false;
    }
    const sameOrigin = to.origin === from.origin;
    const headers: string[] = [];
    let index = 0;
    while (index + 1 < this.headers.length) {
      const name = this.headers[index]!;
      const ofBody = name === "content-encoding" || name === "content-language" || name === "content-location" || name === "content-type";
      const ofOrigin = name === "authorization" || name === "proxy-authorization" || name === "cookie";
      if (!(toGet && ofBody) && !(!sameOrigin && ofOrigin)) {
        __ntsc_array_push_native(headers, name);
        __ntsc_array_push_native(headers, this.headers[index + 1]!);
      }
      index += 2;
    }
    this.headers = headers;
    this.send();
  }
}

export function __ntsc_web_fetch(input?: unknown, init?: unknown): Promise<__ntsc_web_Response> {
  return new Promise<__ntsc_web_Response>((resolve, reject) => {
    new __ntsc_web_Exchange(new __ntsc_web_Request(input, init), resolve, reject).start();
  });
}
