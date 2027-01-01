// The end of the process. Windows ends a program with no window without a word, so nobody hears `onLeave`: what was running is tried again.
import { foreign } from "native:ffi";
import type { i32, ptr, u32 } from "native:ffi";
import { withMemory } from "@meedwire/native-win32/text";

const exit = foreign.lib("c").fn<(code: i32) => void>("exit");
const connected = foreign.lib("wininet").fn<(flags: ptr, zero: u32) => i32>("InternetGetConnectedState");

export function onLeave(_run: () => void): void {}
export function leave(): void { exit(0); }
export function isOnline(): boolean { return withMemory(8, (flags) => connected(flags, 0)) !== 0; }
