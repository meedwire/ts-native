// The window of the system where the person picks files. Each `picker.<system>.ts` is of one system, and the compiler takes the one of the
// target; `pick.ts` decides. Call from a handler: the window opens over the one of the app.
import "native:string";
import { pickWith, type PickedFile, type PickOptions } from "./pick.ts";
import { openPicker } from "./picker.ts";

export { FilePickerError } from "./pick.ts";
export type { Extension, FilePickerErrorCode, PickedFile, PickOptions } from "./pick.ts";

/** The person picks one file; null when they give up. What goes wrong is a `FilePickerError`, and its `code` says what. */
export async function pickFile(options: PickOptions = {}): Promise<PickedFile | null> {
  const picked = await pickWith(openPicker, options, false);
  return picked === null ? null : picked[0] ?? null;
}
/** The person picks one or more files; null when they give up. One file that is refused refuses them all. */
export function pickFiles(options: PickOptions = {}): Promise<PickedFile[] | null> { return pickWith(openPicker, options, true); }
