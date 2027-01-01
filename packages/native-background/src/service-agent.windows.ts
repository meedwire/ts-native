// A task of the Task Scheduler for each service, which looks at each minute if its process is there: so it starts with the login, and again after it
// dies. Windows has no word to end a program with no window, and an event with the name of the task is that word.
import { Date } from "native:date";
import { foreign } from "native:ffi";
import type { i32, ptr, u32 } from "native:ffi";
import { mem } from "native:mem";
import { setTimeout } from "native:timers";
import { withWide } from "@meedwire/native-win32/text";
import { SERVICE } from "./opened.ts";
import { programPath } from "./run.windows.ts";
import { scheduled, type Scheduled } from "./scheduled.windows.ts";
import { minutesIn, taskText } from "./task-windows.ts";
import { WOKEN } from "./woken.ts";

const kernel = foreign.lib("kernel32");
const makeEvent = kernel.fn<(security: ptr, manual: i32, set: i32, name: ptr) => ptr>("CreateEventW");
const openEvent = kernel.fn<(access: u32, inherit: i32, name: ptr) => ptr>("OpenEventW");
const setEvent = kernel.fn<(event: ptr) => i32>("SetEvent");
const waitOne = kernel.fn<(handle: ptr, ms: u32) => u32>("WaitForSingleObject");
const close = kernel.fn<(handle: ptr) => i32>("CloseHandle");

/** How long the scheduler has to take the task before its first hour, and how often the process looks if it was told to end. */
const SOON = 5_000, LOOKS = 1_000;
const MODIFY = 2, SET = 0;

function taskOf(written: string): Scheduled { return scheduled("service." + written); }
function eventName({ task }: Scheduled): string { return "Local\\" + task; }

/** Asks for the service, if it is not there yet: an app asks for the same at each opening. */
export function putService(written: string): void {
  const task = taskOf(written), program = programPath(), argument = WOKEN + SERVICE + written;
  if (minutesIn(task.read(), { program, argument, endless: true }) === undefined) task.put(taskText({ program, argument, endless: true, at: Date.now() + SOON, minutes: 1 }));
}
/** Takes it back, and tells its process to end. */
export function takeService(written: string): void {
  const task = taskOf(written);
  if (task.read() !== "") task.put(undefined);
  const event = withWide(eventName(task), (name) => openEvent(MODIFY, 0, name));
  if (mem.addr(event) === 0) return;
  setEvent(event);
  close(event);
}
/** Runs `run` when this process, the one of the service, is told to end. */
export function onTold(written: string, run: () => void): void {
  const event = withWide(eventName(taskOf(written)), (name) => makeEvent(0, 1, 0, name));
  if (mem.addr(event) === 0) throw new Error("native-background: Windows did not make the event of the service");
  const look = (): void => {
    if (waitOne(event, 0) === SET) run();
    else setTimeout(look, LOOKS);
  };
  look();
}
