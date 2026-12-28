/**
 * One HTTP request through the system's client on Windows: WinHTTP, with the
 * certificates and the proxy of the system. No cookies or automatic redirect:
 * those are the caller's rules.
 */
import "native:string";
import { foreign } from "native:ffi";
import type { ptr } from "native:ffi";
import { __ntsc_url_URL } from "native:url";
import { __ntsc_web_win_ask } from "./winhttp-open.ts";

const __ntsc_web_win_stop = foreign.lib("c").fn<(box: ptr) => void>("ntsc_web_win_stop");

/** Starts the request; its answer comes to `box`. `body` is null when there is none. */
export function __ntsc_web_transport_open(box: number, method: string, url: string, headers: string[], body: { address: number; length: number } | null): void {
  __ntsc_web_win_ask(box, false, method, new __ntsc_url_URL(url), headers, body === null ? 0 : body.address, body === null ? 0 : body.length);
}

/** The thread of the request waits for room by itself. */
export function __ntsc_web_transport_resume(_box: number): void {}

/** The timer of the box is all that holds the program. */
export function __ntsc_web_transport_hold(_box: number, _waits: boolean): void {}

export function __ntsc_web_transport_close(box: number): void {
  __ntsc_web_win_stop(box);
}

/** WinHTTP keeps each Set-Cookie apart. */
export function __ntsc_web_transport_cookies(value: string): string[] {
  return [value];
}
