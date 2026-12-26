// What a control tells the window it is in (WM_NOTIFY and WM_COMMAND), for who made the control.
import { Map } from "native:map";
import { mem } from "native:mem";

const NOTIFY = 0x4e, COMMAND = 0x111;
const listeners = new Map<number, (code: number, at: number) => void>();

// HWND_MESSAGE, while there is no window.
let home = -3;
/** Where controls are made. Many of them tell the window that they were made in, also after they go to another. */
export function controlsHome(): number { return home; }
export function setControlsHome(window: number): void { home = window; }
/** `told` gets the code of the control's header, and where the rest of what it tells is: of memory that is good only during the call, 0 for a simple control. */
export function onControl(control: number, told: (code: number, at: number) => void): void { listeners.set(control, told); }
export function forgetControl(control: number): void { listeners.delete(control); }
/** For the window, with each message that it gets. Answers whether it was of a control with somebody to tell. */
export function tellControl(message: number, wide: number, long: number, at: number): boolean {
  if (message !== NOTIFY && message !== COMMAND || listeners.size === 0 || at === 0) return false;
  // Who tells is a handle, which has 32 bits also where an address has 64.
  const control = message === NOTIFY ? mem.readI32(at, 0) : long, told = listeners.get(control);
  if (told === undefined) return false;
  if (message === NOTIFY) told(mem.readI32(at, 16), at); else told(wide >>> 16, 0);
  return true;
}
