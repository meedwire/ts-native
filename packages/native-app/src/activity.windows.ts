// Windows: the window in front is of this process. The system tells each change in the thread that asked, while it takes its messages.
import { abi, foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { setTimeout } from "native:timers";
import { activityState, type ActivityState } from "./activity-state.ts";
import { withMemory } from "@meedwire/native-win32/text";
import { mem } from "native:mem";

const user = foreign.lib("user32"), kernel = foreign.lib("kernel32");
const front = user.fn<() => ptr>("GetForegroundWindow");
const processOf = user.fn<(window: ptr, process: ptr) => u32>("GetWindowThreadProcessId");
const own = kernel.fn<() => u32>("GetCurrentProcessId");
const hook = user.fn<(from: u32, to: u32, library: ptr, run: ptr, process: u32, thread: u32, flags: u32) => ptr>("SetWinEventHook");

const FOREGROUND = 3;
let state: ActivityState | undefined;

function ours(window: number): boolean {
  if (window === 0) return false;
  return withMemory(4, (at: number): boolean => {
    processOf(window, at);
    return mem.readU32(at) === own();
  });
}
function native_app_foreground(_hook: usize, _event: u32, window: usize, _object: i32, _child: i32, _thread: u32, _time: u32): void {
  state?.tell(ours(window));
  setTimeout((): void => {}, 0);
}
abi.c(native_app_foreground);

function watched(): ActivityState {
  if (state !== undefined) return state;
  const made = activityState(ours(mem.addr(front())));
  state = made;
  if (mem.addr(hook(FOREGROUND, FOREGROUND, 0, foreign.addressOf(native_app_foreground), 0, 0, 0)) === 0) throw new Error("native-app: Windows does not tell which window is in front");
  return made;
}

export function isActive(): boolean { return watched().isActive(); }
export function onActiveChange(listener: (active: boolean) => void): () => void { return watched().onChange(listener); }
