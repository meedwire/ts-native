/** What a system without a wire.<system>.ts would get. Every one the compiler builds for has its own. */
export function __ntsc_web_wire_open(_box: number, _host: string, _port: string, _secure: boolean): void {
  throw new TypeError("WebSocket is not available on this system");
}

export function __ntsc_web_wire_send(_box: number, _address: number, _length: number): void {}

export function __ntsc_web_wire_resume(_box: number): void {}

export function __ntsc_web_wire_close(_box: number): void {}

export function __ntsc_web_wire_bits(): number {
  return 0;
}
