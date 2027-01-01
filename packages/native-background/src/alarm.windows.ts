// The task of the app in the Task Scheduler, which opens it with `WOKEN` each so many minutes while the person is logged in.
import { Date } from "native:date";
import { programPath } from "./run.windows.ts";
import { scheduled } from "./scheduled.windows.ts";
import { minutesIn, taskText } from "./task-windows.ts";
import { WOKEN } from "@meedwire/native-app/opened";

/** The seconds between two wakes that are asked for now; `undefined` for none, or for ones that open another program. */
export function asked(): number | undefined {
  const minutes = minutesIn(scheduled("background").read(), { program: programPath(), argument: WOKEN, endless: false });
  return minutes === undefined ? undefined : minutes * 60;
}
export function ask(seconds: number | undefined): void {
  const minutes = Math.ceil((seconds ?? 0) / 60);
  scheduled("background").put(seconds === undefined ? undefined : taskText({ program: programPath(), argument: WOKEN, endless: false, at: Date.now() + minutes * 60_000, minutes }));
}
/** If there is something to take back, also what another version of the app asked. */
export function isAsked(): boolean { return scheduled("background").read() !== ""; }
