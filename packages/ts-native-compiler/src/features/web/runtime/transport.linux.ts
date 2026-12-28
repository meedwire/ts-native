/** One HTTP request on Linux, where no network client is sure to be installed: the program's own (own-http.ts). */
import { __ntsc_web_own_close, __ntsc_web_own_hold, __ntsc_web_own_open, __ntsc_web_own_resume } from "./own-http.ts";

export function __ntsc_web_transport_open(box: number, method: string, url: string, headers: string[], body: { address: number; length: number } | null): void {
  __ntsc_web_own_open(box, method, url, headers, body === null ? 0 : body.address, body === null ? -1 : body.length);
}

export function __ntsc_web_transport_resume(box: number): void {
  __ntsc_web_own_resume(box);
}

/** The connections are in the loop of the program, and hold it as the box does. */
export function __ntsc_web_transport_hold(box: number, waits: boolean): void {
  __ntsc_web_own_hold(box, waits);
}

export function __ntsc_web_transport_close(box: number): void {
  __ntsc_web_own_close(box);
}

/** Each Set-Cookie comes apart. */
export function __ntsc_web_transport_cookies(value: string): string[] {
  return [value];
}
