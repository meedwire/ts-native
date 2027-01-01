// The queue in the folder of the app, and the two locks between the processes of one app (a system for computers may have two of them: the one with
// the window and the one that the system woke).
import { privateFolder } from "@meedwire/native-app/files";
import { diskAt } from "@meedwire/native-kv";
import type { QueueFile } from "./system.ts";

const decoder = new TextDecoder(), encoder = new TextEncoder();

function place(name: string): string { return privateFolder(undefined) + "/" + name; }

/** The file `name` of the app. `between` is what keeps the other processes out while `alone` runs. */
export function queueFile(name: string, between: <T>(path: string, run: () => T) => T): QueueFile {
  return {
    read: (): string | undefined => {
      const disk = diskAt(place(name));
      try {
        const bytes = disk.read();
        return bytes === undefined ? undefined : decoder.decode(bytes);
      } finally { disk.close(); }
    },
    write: (text: string): void => {
      const disk = diskAt(place(name));
      try { disk.replace(encoder.encode(text)); } finally { disk.close(); }
    },
    alone: <T>(run: () => T): T => between(place(name + ".lock"), run),
  };
}
