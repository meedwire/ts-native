// macOS: the pasteboard of AppKit.
import { NSPasteboard, NSPasteboardTypeString } from "apple:AppKit";

// `board` is any clipboard: the checks use one of their own. The type asks who keeps a history to leave it out (nspasteboard.org).
export function writeBoard(board: NSPasteboard, text: string, secret: boolean): boolean {
  board.clearContents();
  if (secret) board.setStringForType("", "org.nspasteboard.ConcealedType");
  return board.setStringForType(text, NSPasteboardTypeString);
}
export function readBoard(board: NSPasteboard): string { return board.stringForType(NSPasteboardTypeString) ?? ""; }
export function writeClipboard(text: string, options: { secret?: boolean } = {}): boolean { return writeBoard(NSPasteboard.generalPasteboard, text, options.secret === true); }
export function readClipboard(): string { return readBoard(NSPasteboard.generalPasteboard); }
