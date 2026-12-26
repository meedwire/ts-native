// Android: the clipboard service of the Activity.
import { activity } from "android:app";
import { ClipData, ClipboardManager, ClipDescription } from "android:android.content";
import { PersistableBundle } from "android:android.os";

export function writeClipboard(text: string, options: { secret?: boolean } = {}): boolean {
  const clip = ClipData.newPlainText("", text);
  if (options.secret === true) {
    const more = new PersistableBundle();
    more.putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true);
    clip?.getDescription()?.setExtras(more);
  }
  const board = activity.getSystemService(ClipboardManager);
  if (clip === null || board === null) return false;
  board.setPrimaryClip(clip);
  return true;
}
export function readClipboard(): string {
  return activity.getSystemService(ClipboardManager)?.getPrimaryClip()?.getItemAt(0)?.coerceToText(activity) ?? "";
}
