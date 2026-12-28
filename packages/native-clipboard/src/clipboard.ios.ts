// iOS: the pasteboard of UIKit. From iOS 16 the system asks the person before it gives what another app copied, and waits for the answer.
import { NSDictionary, NSNumber } from "apple:Foundation";
import { UIPasteboard, UIPasteboardOptionLocalOnly } from "apple:UIKit";

// No app reads a history here. What is secret does not go to the other devices of the person.
export function writeClipboard(text: string, options: { secret?: boolean } = {}): boolean {
  const board = UIPasteboard.generalPasteboard;
  if (options.secret === true) board.setItemsOptions([NSDictionary.dictionaryWithObjectForKey(text, "public.utf8-plain-text")], NSDictionary.dictionaryWithObjectForKey(NSNumber.numberWithBool(true), UIPasteboardOptionLocalOnly));
  else board.string = text;
  return true;
}
export function readClipboard(): string { return UIPasteboard.generalPasteboard.string ?? ""; }
