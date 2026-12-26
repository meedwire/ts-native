// Android: the Activity.
import { activity } from "android:app";
import { Intent } from "android:android.content";
import { Uri } from "android:android.net";

export function quitApp(): void { activity.finishAndRemoveTask(); }
export function openAddress(address: string): void {
  activity.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(address)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
}
