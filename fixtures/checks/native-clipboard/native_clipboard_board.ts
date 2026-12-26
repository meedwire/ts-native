// The clipboard of macOS, on one that is only of this check and not the one of the person.
import { console } from "native:console";
import { NSPasteboard } from "apple:AppKit";
import { readBoard, writeBoard } from "../../../packages/native-clipboard/src/clipboard.macos.ts";

const board = NSPasteboard.pasteboardWithName("dev.tsnative.check");
if (!writeBoard(board, "ção 😀 123", true) || readBoard(board) !== "ção 😀 123") throw new Error("secret");
if (!writeBoard(board, "456", false) || readBoard(board) !== "456") throw new Error("plain");
console.log("NATIVE_CLIPBOARD_BOARD_DONE");
