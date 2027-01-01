// Android: the `filesDir` of the app, which is already only its own. The system may start the app with no Activity.
import { context } from "android:context";

export { atEnd, fileAt } from "./files-posix.ts";

export function privateFolder(_id: string | undefined): string {
  const folder = context.getFilesDir()?.getAbsolutePath();
  if (folder === undefined) throw new Error("native-app: Android gives no folder for the files of the app");
  return folder;
}
