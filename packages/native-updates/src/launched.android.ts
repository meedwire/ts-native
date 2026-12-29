import { activity } from "android:app";
import { Intent } from "android:android.content";
import { JSON } from "native:json";
import process from "native:process";
import type { Launched, Shipped } from "./launch.ts";
import { hostOf } from "./packed.ts";
import { listPacked } from "./packed-file.ts";

export function launched(): Launched | null {
  const { NATIVE_UPDATES_FOLDER: folder, NATIVE_UPDATES_INSTALLED: installed, NATIVE_UPDATES_SHIPPED: about } = process.env;
  if (folder === undefined || installed === undefined || about === undefined) return null;
  return {
    folder, installed, shipped: JSON.parse<Shipped>(about), host: installed.endsWith("!") ? hostOf(listPacked(installed)) : "",
    well: (): void => { /* Nobody waits: the state says it. */ },
    again: (): boolean => {
      const component = activity.getComponentName();
      if (component === null) return false;
      const intent = Intent.makeRestartActivityTask(component);
      if (intent === null) return false;
      activity.startActivity(intent);
      // The library stays in the process while it lives: only another process opens another version.
      process.exit(0);
      return true;
    },
  };
}
