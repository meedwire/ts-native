// macOS: the application and the workspace of AppKit.
import { NSApplication, NSWorkspace } from "apple:AppKit";
import { NSURL } from "apple:Foundation";

export function quitApp(): void { NSApplication.sharedApplication.terminate(null); }
export function openAddress(address: string): void {
  const url = NSURL.URLWithString(address);
  if (url === null || !NSWorkspace.sharedWorkspace.openURL(url)) throw new Error("native-app: nothing here opens " + address);
}
