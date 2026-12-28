/** What a system without a transport.<system>.ts would get. Every one the compiler builds for has its own. */
export function __ntsc_web_transport_open(_box: number, _method: string, _url: string, _headers: string[], _body: { address: number; length: number } | null): void {
  throw new TypeError("fetch is not available on this system");
}

export function __ntsc_web_transport_resume(_box: number): void {}

export function __ntsc_web_transport_hold(_box: number, _waits: boolean): void {}

export function __ntsc_web_transport_close(_box: number): void {}

export function __ntsc_web_transport_cookies(value: string): string[] {
  return [value];
}
