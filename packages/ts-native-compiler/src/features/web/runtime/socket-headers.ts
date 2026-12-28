/** What a program sends with the handshake of a WebSocket: names and values, one after the other. */
import "native:string";
import { __ntsc_array_push_native } from "native:ts";
import { __ntsc_web_hook_cookies_for } from "./cookie-hooks.ts";
import { __ntsc_web_Headers, __NTSC_WEB_GUARD_REQUEST } from "./headers.ts";

/** The names that make the handshake are its own, and are left out without a word, as `fetch` does with the ones that frame a message. */
export function __ntsc_web_socket_headers(init: unknown): string[] {
  const list: string[] = [];
  if (init === undefined) return list;
  const headers = new __ntsc_web_Headers();
  headers.__ntsc_guard = __NTSC_WEB_GUARD_REQUEST;
  headers.__ntsc_fill(init);
  const entries = headers.entries();
  let index = 0;
  while (index < entries.length) {
    const [name, value] = entries[index]!;
    if (!name.startsWith("sec-websocket-")) {
      __ntsc_array_push_native(list, name);
      __ntsc_array_push_native(list, value);
    }
    index += 1;
  }
  return list;
}

/** HEADERS with the cookies of the jar for this address, which come after the ones the program wrote. */
export function __ntsc_web_socket_cookies(headers: string[], href: string): string[] {
  let line = __ntsc_web_hook_cookies_for(href);
  if (line.byteLength === 0) return headers;
  const list: string[] = [];
  let index = 0;
  while (index + 1 < headers.length) {
    if (headers[index] === "cookie") line = headers[index + 1]! + "; " + line;
    else {
      __ntsc_array_push_native(list, headers[index]!);
      __ntsc_array_push_native(list, headers[index + 1]!);
    }
    index += 2;
  }
  __ntsc_array_push_native(list, "cookie");
  __ntsc_array_push_native(list, line);
  return list;
}
