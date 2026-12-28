// macOS: the address comes in an Apple event, which this takes over from the application. `apple:` does not cross selectors, so the object that
// answers the event is made here, by the runtime of Objective-C. It gets the ones that come to the app open: the one that opened it is handed
// over before any code of the program runs (KNOWN_ISSUES).
import { abi, foreign } from "native:ffi";
import type { ptr, u8, u32, usize, utf8 } from "native:ffi";
import { setTimeout } from "native:timers";
import { NSAppleEventDescriptor, NSAppleEventManager } from "apple:Foundation";
import { linkQueue } from "./link-queue.ts";

const runtime = foreign.lib("c");
const selector = runtime.fn<(name: utf8) => ptr>("sel_registerName");
const classOf = runtime.fn<(name: utf8) => ptr>("objc_getClass");
const newClass = runtime.fn<(base: ptr, name: utf8, extra: usize) => ptr>("objc_allocateClassPair");
const addMethod = runtime.fn<(kind: ptr, name: ptr, code: ptr, types: utf8) => u8>("class_addMethod");
const register = runtime.fn<(kind: ptr) => void>("objc_registerClassPair");
const create = runtime.fn<(kind: ptr, extra: usize) => ptr>("class_createInstance");
const listen = runtime.fn<(manager: ptr, what: ptr, handler: ptr, answer: ptr, eventClass: u32, eventId: u32) => void>("objc_msgSend");

// The codes of the Apple event that opens an address: 'GURL', and '----' for what it carries.
const GET_URL = 0x4755524c, CARRIED = 0x2d2d2d2d;
const links = linkQueue();

function native_app_open_url(_self: ptr, _command: ptr, event: ptr, _reply: ptr): void {
  links.take(NSAppleEventDescriptor.fromPointer(event).paramDescriptorForKeyword(CARRIED)?.stringValue ?? "");
  // A call of the system by itself does not wake the page; a timer does.
  setTimeout((): void => {}, 0);
}
abi.c(native_app_open_url);

function start(): void {
  const kind = newClass(classOf("NSObject"), "NtsAppLinks", 0), name = selector("native_app_open:reply:");
  addMethod(kind, name, foreign.addressOf(native_app_open_url), "v@:@@");
  register(kind);
  // It is held for as long as the app is.
  listen(NSAppleEventManager.sharedAppleEventManager().nativeReference, selector("setEventHandler:andSelector:forEventClass:andEventID:"), create(kind, 0), name, GET_URL, GET_URL);
}
// As the program starts: an address that comes before anyone listens waits.
start();

export function onLink(listener: (address: string) => void): () => void { return links.on(listener); }
