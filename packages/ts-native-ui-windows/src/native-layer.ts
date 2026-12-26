// The components of the system in the window of Windows: windows inside of it. The page is over them (DirectComposition).
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import type { NativeLayer } from "@meedwire/ts-native-ui-engine/box-tree/natives";
import { ntuiChildProc } from "./child-proc.ts";
import { WINDOW_TAKER } from "./window-proc.ts";

const layerUser = foreign.lib("user32");
const layerParent = layerUser.fn<(window: ptr, parent: ptr) => ptr>("SetParent");
const layerPlace = layerUser.fn<(window: ptr, after: ptr, x: i32, y: i32, width: i32, height: i32, flags: u32) => i32>("SetWindowPos");
const layerShow = layerUser.fn<(window: ptr, how: i32) => i32>("ShowWindow");
const layerKeep = layerUser.fn<(window: ptr, what: i32, word: usize) => usize>("SetWindowLongPtrW");
const PROC = -4;

export function windowsNatives(window: number, ask: () => void): NativeLayer {
  return {
    add: (view: number): void => {
      layerParent(view, window);
      layerKeep(view, WINDOW_TAKER, layerKeep(view, PROC, foreign.addressOf(ntuiChildProc)));
    },
    place: (view: number, left: number, top: number, width: number, height: number): void => {
      // SWP_NOZORDER, SWP_NOACTIVATE and SWP_SHOWWINDOW.
      layerPlace(view, 0, left, top, width, height, 0x54);
    },
    hide: (view: number): void => { layerShow(view, 0); },
    remove: (view: number): void => { layerShow(view, 0); },
    ask,
  };
}
