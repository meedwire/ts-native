// The components of the system in the window of macOS: views in the one that the host keeps under the page (`host/main.swift`).
import { foreign } from "native:ffi";
import type { f64, ptr, usize, utf8 } from "native:ffi";
import { library } from "native:link";
import type { NativeLayer } from "@meedwire/ts-native-ui-engine/box-tree/natives";

library("objc");
const libc = foreign.lib("c");
const selector = libc.fn<(name: utf8) => ptr>("sel_registerName");
const send = libc.fn<(to: ptr, what: ptr) => void>("objc_msgSend");
const sendView = libc.fn<(to: ptr, what: ptr, view: ptr) => void>("objc_msgSend");
const sendOn = libc.fn<(to: ptr, what: ptr, on: usize) => void>("objc_msgSend");
// A point or a size.
const sendPair = libc.fn<(to: ptr, what: ptr, a: f64, b: f64) => void>("objc_msgSend");

// A view measures in points: SCALE says how many pixels one has now.
export function macNatives(container: number, scale: () => number): NativeLayer {
  const add = selector("addSubview:"), hide = selector("setHidden:"), origin = selector("setFrameOrigin:"), size = selector("setFrameSize:"), remove = selector("removeFromSuperview"), ask = selector("askFrame");
  return {
    add: (view: number): void => { sendView(container, add, view); },
    place: (view: number, left: number, top: number, width: number, height: number): void => {
      const unit = 1 / scale();
      sendPair(view, size, width * unit, height * unit);
      sendPair(view, origin, left * unit, top * unit);
      sendOn(view, hide, 0);
    },
    hide: (view: number): void => { sendOn(view, hide, 1); },
    remove: (view: number): void => { send(view, remove); },
    ask: (): void => { send(container, ask); },
  };
}
