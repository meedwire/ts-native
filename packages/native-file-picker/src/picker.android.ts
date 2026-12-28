// Android: the documents of the system, which lends what is picked to the app: it needs no permission.
import { foreign } from "native:ffi";
import type { i32, ptr, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { setTimeout } from "native:timers";
import { activity, startForResult } from "android:app";
import { Activity } from "android:android.app";
import { ContentResolver, Intent } from "android:android.content";
import { Uri } from "android:android.net";
import { OpenableColumns } from "android:android.provider";
import { MimeTypeMap } from "android:android.webkit";
import { androidTypes, FilePickerError, type ChosenFile, type Filter } from "./pick.ts";
import { JOB_ARGS, JOB_CHECK, JOB_CLOSE, JOB_DOCUMENT, JOB_FD, JOB_MODE, JOB_OPEN, JOB_SOURCE } from "./read-job.ts";
import { native_file_picker_read } from "./read-thread.android.ts";
import { readInThread } from "./reading.ts";

const system = foreign.lib("c"), java = foreign.table("jni", { receiver: 0 });
const envOf = system.fn<(cell: ptr) => ptr>("ntsc_jni_env"), memory = system.fn<(bytes: usize) => ptr>("malloc");
const classOf = java.fn<(env: ptr, object: ptr) => ptr>("GetObjectClass"), findClass = java.fn<(env: ptr, name: utf8) => ptr>("FindClass");
const methodOf = java.fn<(env: ptr, kind: ptr, name: utf8, descriptor: utf8) => ptr>("GetMethodID");
const textOf = java.fn<(env: ptr, text: utf8) => ptr>("NewStringUTF"), keep = java.fn<(env: ptr, object: ptr) => ptr>("NewGlobalRef");
const enter = java.fn<(env: ptr, room: i32) => i32>("PushLocalFrame"), leave = java.fn<(env: ptr, keep: ptr) => ptr>("PopLocalFrame");

export function openPicker(filter: Filter, many: boolean): Promise<ChosenFile[] | null> {
  const known = MimeTypeMap.getSingleton(), types = androidTypes(filter, (extension) => known?.getMimeTypeFromExtension(extension) ?? null);
  const intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
  intent.addCategory(Intent.CATEGORY_OPENABLE).setType(types.length === 1 ? types[0] ?? "*/*" : "*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, many);
  if (types.length > 1) intent.putExtraStringArray(Intent.EXTRA_MIME_TYPES, types);
  return new Promise((resolve, reject) => {
    // The answer goes through a timer, which wakes the page: a call of the system by itself does not.
    const answered = (result: number, data: Intent | null): void => {
      const documents = result === Activity.RESULT_OK && data !== null ? documentsOf(data) : null;
      setTimeout(() => {
        try { resolve(documents === null ? null : documents.map(fileAt)); } catch { reject(new FilePickerError("unreadable")); }
      }, 0);
    };
    try { startForResult(intent, answered); } catch (error) {
      reject(error instanceof Error && error.message.includes("ActivityNotFoundException") ? new FilePickerError("unavailable") : error);
    }
  });
}
function documentsOf(data: Intent): Uri[] {
  const clip = data.getClipData(), documents: Uri[] = [];
  for (let i = 0; clip !== null && i < clip.getItemCount(); i++) {
    const document = clip.getItemAt(i)?.getUri() ?? null;
    if (document !== null) documents.push(document);
  }
  const one = documents.length === 0 ? data.getData() : null;
  if (one !== null) documents.push(one);
  return documents;
}
function fileAt(document: Uri): ChosenFile {
  const resolver = activity.getContentResolver();
  if (resolver === null) throw new FilePickerError("unreadable");
  const row = resolver.query(document, [OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE], null, null, null);
  let name = "", size: number | null = null;
  if (row !== null) {
    try {
      if (row.moveToFirst()) {
        name = row.isNull(0) ? "" : row.getString(0) ?? "";
        size = row.isNull(1) ? null : row.getLong(1);
      }
    } finally { row.close(); }
  }
  return {
    name, type: resolver.getType(document), size,
    read: (most: number): Promise<Uint8Array | null> => readInThread(foreign.addressOf(native_file_picker_read), size, most, (job: number): number => prepare(job, resolver, document)),
  };
}
// The methods are found here: a thread of the program only knows the classes of the system. The thread gives the references back.
function prepare(job: number, resolver: ContentResolver, document: Uri): number {
  const values = memory(16), env = envOf(values);
  enter(env, 8);
  const file = findClass(env, "android/os/ParcelFileDescriptor"), kept = keep(env, document.nativeReference), mode = keep(env, textOf(env, "r"));
  mem.writePtr(job, JOB_SOURCE, keep(env, resolver.nativeReference));
  mem.writePtr(job, JOB_DOCUMENT, kept);
  mem.writePtr(job, JOB_MODE, mode);
  mem.writePtr(job, JOB_OPEN, methodOf(env, classOf(env, resolver.nativeReference), "openFileDescriptor", "(Landroid/net/Uri;Ljava/lang/String;)Landroid/os/ParcelFileDescriptor;"));
  mem.writePtr(job, JOB_FD, methodOf(env, file, "getFd", "()I"));
  mem.writePtr(job, JOB_CHECK, methodOf(env, file, "checkError", "()V"));
  mem.writePtr(job, JOB_CLOSE, methodOf(env, file, "close", "()V"));
  leave(env, 0);
  // Each value of a call of Java takes 8 bytes.
  mem.writePtr(values, 0, kept);
  mem.writePtr(values, 8, mode);
  mem.writePtr(job, JOB_ARGS, values);
  return mem.addr(values);
}
