// iOS: the application of UIKit.
import { console } from "native:console";
import { NSDictionary, NSURL } from "apple:Foundation";
import { UIApplication } from "apple:UIKit";

// The system has no way for an app to end itself, and one that calls `exit` is taken for one that broke.
export function quitApp(): void { throw new Error("native-app: iOS does not let an app end itself"); }
export function openAddress(address: string): void {
  const url = NSURL.URLWithString(address);
  if (url === null) throw new Error("native-app: nothing here opens " + address);
  // The answer comes after the other app is in front, when there is nobody to throw to.
  UIApplication.sharedApplication?.openURLOptionsCompletionHandler(url, NSDictionary.dictionary(), (opened): void => { if (!opened) console.error("native-app: nothing here opens " + address); });
}
