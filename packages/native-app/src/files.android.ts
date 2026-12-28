// Android: the `filesDir` of the app, which is already only its own.
import { activity } from "android:app";

export { atEnd, fileAt } from "./files-posix.ts";

export function privateFolder(_id: string | undefined): string {
  const folder = activity.getFilesDir()?.getAbsolutePath();
  if (folder === undefined) throw new Error("native-app: Android gives no folder for the files of the app");
  return folder;
}
