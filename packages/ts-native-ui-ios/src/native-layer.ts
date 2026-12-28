// The components of the system in the window of iOS: views in the one that `window.ts` keeps under the page. `ts-native-ui-macos/src/native-layer.ts` is the same for macOS.
import { foreign } from "native:ffi";
import type { f64, ptr, usize, utf8 } from "native:ffi";
import type { NativeLayer } from "@meedwire/ts-native-ui-engine/box-tree/natives";

const runtime = foreign.lib("c");
const selector = runtime.fn<(name: utf8) => ptr>("sel_registerName");
const send = runtime.fn<(to: ptr, what: ptr) => void>("objc_msgSend");
const sendView = runtime.fn<(to: ptr, what: ptr, view: ptr) => void>("objc_msgSend");
const sendOn = runtime.fn<(to: ptr, what: ptr, on: usize) => void>("objc_msgSend");
const sendFrame = runtime.fn<(to: ptr, what: ptr, left: f64, top: f64, width: f64, height: f64) => void>("objc_msgSend");

// A view measures in points: SCALE says how many pixels one has now.
export function iosNatives(container: ptr, scale: () => number, ask: () => void): NativeLayer {
  const add = selector("addSubview:"), hide = selector("setHidden:"), frame = selector("setFrame:"), remove = selector("removeFromSuperview");
  return {
    add: (view: number): void => { sendView(container, add, view); },
    place: (view: number, left: number, top: number, width: number, height: number): void => {
      const unit = 1 / scale();
      sendFrame(view, frame, left * unit, top * unit, width * unit, height * unit);
      sendOn(view, hide, 0);
    },
    hide: (view: number): void => { sendOn(view, hide, 1); },
    remove: (view: number): void => { send(view, remove); },
    ask,
  };
}
