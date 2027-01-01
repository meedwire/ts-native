// A task of the app in the Task Scheduler. Its text, in the folder of the app, is what says what is asked: the scheduler answers in the language of
// the system.
import { console } from "native:console";
import { foreign } from "native:ffi";
import type { i32, ptr, u32 } from "native:ffi";
import { setTimeout } from "native:timers";
import "native:string";
import { privateFolder } from "@meedwire/native-app/files";
import { win32FileText, win32KeepFile } from "@meedwire/native-win32/files";
import { withWide } from "@meedwire/native-win32/text";
import { runSystem } from "./run.windows.ts";

const kernel = foreign.lib("kernel32");
const erase = kernel.fn<(path: ptr) => i32>("DeleteFileW");
const lastError = kernel.fn<() => u32>("GetLastError");

/** How long the scheduler has to take a task before its answer is looked at. */
const ANSWERED = 10_000;

export interface Scheduled {
  readonly task: string;
  /** "" without one. */
  read(): string;
  /** Puts `text` in the place of the task, or takes it out. */
  put(text: string | undefined): void;
}
/** `kind` is what goes after the id of the app. */
export function scheduled(kind: string): Scheduled {
  const folder = privateFolder(undefined), path = folder + "\\" + kind + ".xml", task = folder.slice(folder.lastIndexOf("\\") + 1) + "." + kind;
  return {
    task,
    read: (): string => win32FileText(path),
    put: (text: string | undefined): void => {
      let words = "/Delete /F /TN \"" + task + "\"";
      if (text === undefined) {
        if (withWide(path, (at) => erase(at)) === 0) throw new Error("native-background: could not take out " + path + " (" + lastError() + ")");
      } else {
        if (!win32KeepFile(path, text)) throw new Error("native-background: could not write " + path);
        words = "/Create /F /TN \"" + task + "\" /XML \"" + path + "\"";
      }
      const change = runSystem("schtasks.exe", words);
      setTimeout((): void => {
        const code = change.end(0);
        if (code !== undefined && code !== 0) console.error("native-background: the Task Scheduler refused " + task + " (" + code + "): with the app closed it does not run");
      }, ANSWERED);
    },
  };
}
