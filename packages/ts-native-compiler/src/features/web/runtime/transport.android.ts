/**
 * One HTTP request through the system's client on Android: HttpURLConnection,
 * with the certificates and the proxy of the system and the network rules of
 * the app (a release app has no plain http: unless its manifest says so). No
 * cache, cookies or automatic redirect: those are the caller's rules.
 */
import "native:string";
import { foreign } from "native:ffi";
import type { ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import {
  __ntsc_web_java_do, __ntsc_web_java_enter, __ntsc_web_java_find, __ntsc_web_java_give, __ntsc_web_java_leave, __ntsc_web_java_prepare,
  __ntsc_web_java_set, __ntsc_web_java_start, __ntsc_web_java_string, __ntsc_web_java_type,
} from "./java-names.ts";

const __ntsc_web_c = foreign.lib("c");
const __ntsc_web_array = __ntsc_web_c.fn<(bytes: ptr, length: usize) => ptr>("ntsc_web_java_bytes");
const __ntsc_web_cancel = __ntsc_web_c.fn<(box: ptr) => void>("ntsc_web_java_cancel");

let __ntsc_web_url_type = 0;
let __ntsc_web_url_new = 0;
let __ntsc_web_url_open = 0;
let __ntsc_web_set_method = 0;
let __ntsc_web_set_redirects = 0;
let __ntsc_web_set_caches = 0;
let __ntsc_web_set_timeout = 0;
let __ntsc_web_set_header = 0;
let __ntsc_web_set_output = 0;
let __ntsc_web_set_length = 0;

function __ntsc_web_start_java(): void {
  const table = __ntsc_web_java_prepare();
  const type = __ntsc_web_java_type("java/net/HttpURLConnection");
  // The order of java.ts.
  mem.writeUsize(table, 8, __ntsc_web_java_find(type, "getOutputStream", "()Ljava/io/OutputStream;", false));
  mem.writeUsize(table, 16, __ntsc_web_java_find(type, "getResponseCode", "()I", false));
  mem.writeUsize(table, 24, __ntsc_web_java_find(type, "getHeaderFieldKey", "(I)Ljava/lang/String;", false));
  mem.writeUsize(table, 32, __ntsc_web_java_find(type, "getHeaderField", "(I)Ljava/lang/String;", false));
  mem.writeUsize(table, 40, __ntsc_web_java_find(type, "getInputStream", "()Ljava/io/InputStream;", false));
  mem.writeUsize(table, 48, __ntsc_web_java_find(type, "getErrorStream", "()Ljava/io/InputStream;", false));
  mem.writeUsize(table, 56, __ntsc_web_java_find(type, "disconnect", "()V", false));
  mem.writeUsize(table, 96, foreign.symbolAddress("ntsc_web_java_cancelling"));
  __ntsc_web_set_method = __ntsc_web_java_find(type, "setRequestMethod", "(Ljava/lang/String;)V", false);
  __ntsc_web_set_redirects = __ntsc_web_java_find(type, "setInstanceFollowRedirects", "(Z)V", false);
  __ntsc_web_set_caches = __ntsc_web_java_find(type, "setUseCaches", "(Z)V", false);
  __ntsc_web_set_timeout = __ntsc_web_java_find(type, "setReadTimeout", "(I)V", false);
  __ntsc_web_set_header = __ntsc_web_java_find(type, "setRequestProperty", "(Ljava/lang/String;Ljava/lang/String;)V", false);
  __ntsc_web_set_output = __ntsc_web_java_find(type, "setDoOutput", "(Z)V", false);
  __ntsc_web_set_length = __ntsc_web_java_find(type, "setFixedLengthStreamingMode", "(I)V", false);
  const url = __ntsc_web_java_type("java/net/URL");
  __ntsc_web_url_new = __ntsc_web_java_find(url, "<init>", "(Ljava/lang/String;)V", false);
  __ntsc_web_url_open = __ntsc_web_java_find(url, "openConnection", "()Ljava/net/URLConnection;", false);
  __ntsc_web_url_type = url;
}

/** Starts the request; its answer comes to `box`. `body` is null when there is none. */
export function __ntsc_web_transport_open(box: number, method: string, url: string, headers: string[], body: { address: number; length: number } | null): void {
  if (__ntsc_web_url_type === 0) __ntsc_web_start_java();
  __ntsc_web_java_enter();
  try {
    const address = __ntsc_web_java_do(3, __ntsc_web_url_type, __ntsc_web_url_new, __ntsc_web_java_string(url), 0);
    const connection = __ntsc_web_java_do(1, address, __ntsc_web_url_open, 0, 0);
    __ntsc_web_java_do(0, connection, __ntsc_web_set_method, __ntsc_web_java_string(method), 0);
    __ntsc_web_java_do(0, connection, __ntsc_web_set_redirects, 0, 0);
    __ntsc_web_java_do(0, connection, __ntsc_web_set_caches, 0, 0);
    // Milliseconds without a byte before the request fails, as in Chrome.
    __ntsc_web_java_do(0, connection, __ntsc_web_set_timeout, 300000, 0);
    let index = 0;
    let typed = false;
    while (index + 1 < headers.length) {
      if (headers[index] === "content-type") typed = true;
      __ntsc_web_java_do(0, connection, __ntsc_web_set_header, __ntsc_web_java_string(headers[index]!), __ntsc_web_java_string(headers[index + 1]!));
      index += 2;
    }
    if (body !== null) {
      // Without a type the system says it is a form. This is what a body with no type means (RFC 9110, 8.3).
      if (!typed) {
        __ntsc_web_java_do(0, connection, __ntsc_web_set_header, __ntsc_web_java_string("content-type"), __ntsc_web_java_string("application/octet-stream"));
      }
      __ntsc_web_java_do(0, connection, __ntsc_web_set_output, 1, 0);
      __ntsc_web_java_do(0, connection, __ntsc_web_set_length, body.length, 0);
      __ntsc_web_java_give(box, 8, __ntsc_web_array(body.address, body.length));
      __ntsc_web_java_set(box, 2, body.length);
    }
    __ntsc_web_java_give(box, 0, connection);
    if (__ntsc_web_java_start(foreign.symbolAddress("ntsc_web_java_http"), box) === 0) throw new TypeError("No thread for the request");
  } finally {
    __ntsc_web_java_leave();
  }
}

/** The thread of the request waits for room by itself. */
export function __ntsc_web_transport_resume(_box: number): void {}

/** The timer of the box is all that holds the program. */
export function __ntsc_web_transport_hold(_box: number, _waits: boolean): void {}

export function __ntsc_web_transport_close(box: number): void {
  __ntsc_web_cancel(box);
}

/** Java keeps each Set-Cookie apart. */
export function __ntsc_web_transport_cookies(value: string): string[] {
  return [value];
}
