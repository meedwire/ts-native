// A file that the window of macOS or of iOS gave, before it is read.
import { foreign } from "native:ffi";
import type { ptr, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { NSFileManager, NSURL } from "apple:Foundation";
import { UTType } from "apple:UniformTypeIdentifiers";
import type { ChosenFile } from "./pick.ts";
import { JOB_SOURCE } from "./read-job.ts";
import { native_file_picker_read } from "./read-thread.apple.ts";
import { readInThread } from "./reading.ts";

const copyText = foreign.lib("c").fn<(text: utf8) => ptr>("strdup");

export function fileAt(url: NSURL): ChosenFile {
  const path = url.path ?? "", size = sizeOf(path);
  return {
    name: url.lastPathComponent ?? "", type: UTType.typeWithFilenameExtension(url.pathExtension ?? "")?.preferredMIMEType ?? null, size,
    read: (most: number): Promise<Uint8Array | null> => readInThread(foreign.addressOf(native_file_picker_read), size, most, (job: number): number => {
      const text = mem.addr(copyText(path));
      mem.writeUsize(job, JOB_SOURCE, text);
      return text;
    }),
  };
}
function sizeOf(path: string): number | null {
  try { return NSFileManager.defaultManager.attributesOfItemAtPath(path).fileSize(); } catch { return null; }
}
