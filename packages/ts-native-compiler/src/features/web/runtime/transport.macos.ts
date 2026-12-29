/**
 * One HTTP request through the system's client on Apple systems: NSURLSession,
 * with the certificates, proxies, connections and protocols (HTTP/1.1, 2 and 3)
 * of the system. No cache, cookies, stored credentials or automatic redirect:
 * those are the caller's rules.
 *
 * Foundation is loaded on the first request, not with the program.
 */
import "native:string";
import { foreign } from "native:ffi";
import type { f64, i32, ptr, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_array_push_native, __ntsc_string_byte_length_native, __ntsc_string_data_address_native } from "native:ts";
import "./apple-delegate.ts";
import { __ntsc_web_room } from "./source.ts";

const __ntsc_web_c = foreign.lib("c");
const __ntsc_web_dlopen = __ntsc_web_c.fn<(name: utf8, flags: i32) => ptr>("dlopen");
const __ntsc_web_dlsym = __ntsc_web_c.fn<(library: ptr, name: utf8) => ptr>("dlsym");
const __ntsc_web_set_table = __ntsc_web_c.fn<(table: ptr) => void>("ntsc_web_apple_table");
const __ntsc_web_keep = __ntsc_web_c.fn<(box: ptr) => void>("ntsc_web_box_keep");
const __ntsc_web_own = __ntsc_web_c.fn<(box: ptr, word: usize) => usize>("ntsc_web_box_own");
const __ntsc_web_set_own = __ntsc_web_c.fn<(box: ptr, word: usize, value: usize) => void>("ntsc_web_box_set_own");
const __ntsc_web_by_name = foreign.indirect<(name: utf8) => ptr>();
const __ntsc_web_make_class = foreign.indirect<(parent: ptr, name: utf8, extra: usize) => ptr>();
const __ntsc_web_add_method = foreign.indirect<(type: ptr, what: ptr, code: ptr, types: utf8) => i32>();
const __ntsc_web_register = foreign.indirect<(type: ptr) => void>();
const __ntsc_web_push = foreign.indirect<() => ptr>();
const __ntsc_web_pop = foreign.indirect<(pool: ptr) => void>();
const __ntsc_web_send = foreign.indirect<(self: ptr, what: ptr) => ptr>();
const __ntsc_web_send_p = foreign.indirect<(self: ptr, what: ptr, a: ptr) => ptr>();
const __ntsc_web_send_pp = foreign.indirect<(self: ptr, what: ptr, a: ptr, b: ptr) => ptr>();
const __ntsc_web_send_ppp = foreign.indirect<(self: ptr, what: ptr, a: ptr, b: ptr, c: ptr) => ptr>();
const __ntsc_web_send_d = foreign.indirect<(self: ptr, what: ptr, a: f64) => ptr>();
const __ntsc_web_set_box = foreign.indirect<(object: ptr, key: ptr, value: ptr, policy: usize) => void>();
const __ntsc_web_make_url = foreign.indirect<(allocator: ptr, bytes: ptr, length: usize, encoding: usize, base: ptr, compatible: i32) => ptr>();

let __ntsc_web_table = 0;
let __ntsc_web_library = 0;
let __ntsc_web_session = 0;
// Functions of the system, looked up once: a request asks for some thirty names, and a lookup goes through every library that is loaded.
let __ntsc_web_class_of = 0;
let __ntsc_web_selector_of = 0;
let __ntsc_web_push_pool = 0;
let __ntsc_web_pop_pool = 0;
let __ntsc_web_url_of = 0;

function __ntsc_web_symbol(name: string): number {
  return mem.addr(__ntsc_web_dlsym(__ntsc_web_library, name));
}

function __ntsc_web_class(name: string): number {
  return mem.addr(__ntsc_web_by_name(__ntsc_web_class_of, name));
}

function __ntsc_web_selector(name: string): number {
  return mem.addr(__ntsc_web_by_name(__ntsc_web_selector_of, name));
}

function __ntsc_web_tell(self: number, what: string): number {
  return mem.addr(__ntsc_web_send(mem.readUsize(__ntsc_web_table, 0), self, __ntsc_web_selector(what)));
}

function __ntsc_web_tell_p(self: number, what: string, a: number): number {
  return mem.addr(__ntsc_web_send_p(mem.readUsize(__ntsc_web_table, 0), self, __ntsc_web_selector(what), a));
}

function __ntsc_web_tell_pp(self: number, what: string, a: number, b: number): number {
  return mem.addr(__ntsc_web_send_pp(mem.readUsize(__ntsc_web_table, 0), self, __ntsc_web_selector(what), a, b));
}

/**
 * A string of the system for as long as the pool around it lives. Mutable,
 * because a short NSString is a tagged pointer, whose top bits a number loses.
 */
function __ntsc_web_ns_text(text: string): number {
  const string = __ntsc_web_tell(__ntsc_web_class("NSMutableString"), "alloc");
  // NSUTF8StringEncoding
  const made = mem.addr(__ntsc_web_send_ppp(mem.readUsize(__ntsc_web_table, 0), string,
    __ntsc_web_selector("initWithBytes:length:encoding:"), __ntsc_string_data_address_native(text), __ntsc_string_byte_length_native(text), 4));
  return __ntsc_web_tell(made, "autorelease");
}

function __ntsc_web_method(type: number, name: string, code: number, types: string): void {
  __ntsc_web_add_method(__ntsc_web_symbol("class_addMethod"), type, __ntsc_web_selector(name), code, types);
}

function __ntsc_web_start_apple(): void {
  // RTLD_LAZY; the framework is in the system's shared cache.
  __ntsc_web_library = mem.addr(__ntsc_web_dlopen("/System/Library/Frameworks/Foundation.framework/Foundation", 1));
  if (__ntsc_web_library === 0) throw new TypeError("fetch failed: Foundation is not available");
  __ntsc_web_class_of = __ntsc_web_symbol("objc_getClass");
  __ntsc_web_selector_of = __ntsc_web_symbol("sel_registerName");
  __ntsc_web_push_pool = __ntsc_web_symbol("objc_autoreleasePoolPush");
  __ntsc_web_pop_pool = __ntsc_web_symbol("objc_autoreleasePoolPop");
  __ntsc_web_url_of = __ntsc_web_symbol("CFURLCreateAbsoluteURLWithBytes");
  const table = __ntsc_web_room(120);
  __ntsc_web_table = table;
  // The order of apple-delegate.ts.
  mem.writeUsize(table, 0, __ntsc_web_symbol("objc_msgSend"));
  mem.writeUsize(table, 8, __ntsc_web_symbol("objc_getAssociatedObject"));
  mem.writeUsize(table, 16, __ntsc_web_symbol("objc_setAssociatedObject"));
  const selectors = ["statusCode", "allHeaderFields", "allKeys", "count", "objectAtIndex:", "objectForKey:", "UTF8String", "length",
    "getBytes:length:", "suspend", "code", "localizedDescription"];
  let index = 0;
  while (index < selectors.length) {
    mem.writeUsize(table, 24 + index * 8, __ntsc_web_selector(selectors[index]!));
    index += 1;
  }
  __ntsc_web_set_table(table);

  const type = mem.addr(__ntsc_web_make_class(__ntsc_web_symbol("objc_allocateClassPair"), __ntsc_web_class("NSObject"), "NtscWebDelegate", 0));
  __ntsc_web_method(type, "URLSession:task:willPerformHTTPRedirection:newRequest:completionHandler:", foreign.symbolAddress("ntsc_web_apple_redirect"), "v@:@@@@@?");
  __ntsc_web_method(type, "URLSession:dataTask:didReceiveResponse:completionHandler:", foreign.symbolAddress("ntsc_web_apple_response"), "v@:@@@@?");
  __ntsc_web_method(type, "URLSession:dataTask:didReceiveData:", foreign.symbolAddress("ntsc_web_apple_data"), "v@:@@@");
  __ntsc_web_method(type, "URLSession:task:didCompleteWithError:", foreign.symbolAddress("ntsc_web_apple_done"), "v@:@@@");
  __ntsc_web_register(__ntsc_web_symbol("objc_registerClassPair"), type);

  const configuration = __ntsc_web_tell(__ntsc_web_class("NSURLSessionConfiguration"), "ephemeralSessionConfiguration");
  __ntsc_web_tell_p(configuration, "setURLCache:", 0);
  __ntsc_web_tell_p(configuration, "setHTTPCookieStorage:", 0);
  __ntsc_web_tell_p(configuration, "setURLCredentialStorage:", 0);
  __ntsc_web_tell_p(configuration, "setHTTPShouldSetCookies:", 0);
  __ntsc_web_tell_p(configuration, "setHTTPMaximumConnectionsPerHost:", 6);
  // Seconds without a byte before the request fails, as in Chrome.
  __ntsc_web_send_d(mem.readUsize(table, 0), configuration, __ntsc_web_selector("setTimeoutIntervalForRequest:"), 300);
  const delegate = __ntsc_web_tell(type, "new");
  __ntsc_web_session = mem.addr(__ntsc_web_send_ppp(mem.readUsize(table, 0), __ntsc_web_class("NSURLSession"),
    __ntsc_web_selector("sessionWithConfiguration:delegate:delegateQueue:"), configuration, delegate, 0));
  __ntsc_web_tell(__ntsc_web_session, "retain");
}

/** Starts the request; its answer comes to `box`. `body` is null when there is none. */
export function __ntsc_web_transport_open(box: number, method: string, url: string, headers: string[], body: { address: number; length: number } | null): void {
  if (__ntsc_web_library === 0) __ntsc_web_start_apple();
  const pool = mem.addr(__ntsc_web_push(__ntsc_web_push_pool));
  // CFURL takes the bytes of the URL as they are; NSURL's own parser is RFC 3986's and refuses some of WHATWG's.
  const address = mem.addr(__ntsc_web_make_url(__ntsc_web_url_of, 0,
    __ntsc_string_data_address_native(url), __ntsc_string_byte_length_native(url), 0x08000100, 0, 1));
  if (address === 0) {
    __ntsc_web_pop(__ntsc_web_pop_pool, pool);
    throw new TypeError("Failed to parse URL from " + url);
  }
  const request = __ntsc_web_tell_p(__ntsc_web_class("NSMutableURLRequest"), "requestWithURL:", address);
  __ntsc_web_tell(address, "release");
  __ntsc_web_tell_p(request, "setHTTPMethod:", __ntsc_web_ns_text(method));
  let index = 0;
  let typed = false;
  while (index + 1 < headers.length) {
    if (headers[index] === "content-type") typed = true;
    __ntsc_web_tell_pp(request, "setValue:forHTTPHeaderField:", __ntsc_web_ns_text(headers[index + 1]!), __ntsc_web_ns_text(headers[index]!));
    index += 2;
  }
  if (body !== null) {
    // Without a type the system says a POST is a form. This is what a body with no type means (RFC 9110, 8.3).
    if (method === "POST" && !typed) {
      __ntsc_web_tell_pp(request, "setValue:forHTTPHeaderField:", __ntsc_web_ns_text("application/octet-stream"), __ntsc_web_ns_text("content-type"));
    }
    __ntsc_web_tell_p(request, "setHTTPBody:", __ntsc_web_tell_pp(__ntsc_web_class("NSMutableData"), "dataWithBytes:length:", body.address, body.length));
  }
  // Otherwise a text answer waits for its first 512 bytes, or its end, while the system guesses what it is.
  __ntsc_web_send_ppp(mem.readUsize(__ntsc_web_table, 0), __ntsc_web_class("NSURLProtocol"), __ntsc_web_selector("setProperty:forKey:inRequest:"),
    __ntsc_web_tell_p(__ntsc_web_class("NSNumber"), "numberWithBool:", 0), __ntsc_web_ns_text("_kCFURLConnectionPropertyShouldSniff"), request);
  const task = __ntsc_web_tell_p(__ntsc_web_session, "dataTaskWithRequest:", request);
  __ntsc_web_tell(task, "retain");
  __ntsc_web_set_own(box, 0, task);
  __ntsc_web_keep(box);
  __ntsc_web_set_box(mem.readUsize(__ntsc_web_table, 16), task, __ntsc_web_table, box, 0);
  __ntsc_web_tell(task, "resume");
  __ntsc_web_pop(__ntsc_web_pop_pool, pool);
}

/** The queue has room again. */
export function __ntsc_web_transport_resume(box: number): void {
  __ntsc_web_tell(__ntsc_web_own(box, 0), "resume");
}

/** The timer of the box is all that holds the program. */
export function __ntsc_web_transport_hold(_box: number, _waits: boolean): void {}

/** The program is done with the request, answered or not. */
export function __ntsc_web_transport_close(box: number): void {
  const task = __ntsc_web_own(box, 0);
  if (task === 0) return;
  __ntsc_web_set_own(box, 0, 0);
  __ntsc_web_tell(task, "cancel");
  __ntsc_web_tell(task, "release");
}

/**
 * The Set-Cookie headers of an answer: the system joins them with ", ", so a
 * comma starts another cookie when a name and "=" come after it (the comma of
 * an Expires date is followed by a day).
 */
export function __ntsc_web_transport_cookies(joined: string): string[] {
  const cookies: string[] = [];
  let start = 0;
  let at = joined.byteIndexOf(",");
  while (at >= 0) {
    let end = at + 1;
    while (end < joined.byteLength && joined.byteAt(end) === 32) end += 1;
    const name = end;
    while (end < joined.byteLength && __ntsc_web_cookie_name(joined.byteAt(end))) end += 1;
    if (end > name && end < joined.byteLength && joined.byteAt(end) === 61) {
      __ntsc_array_push_native(cookies, joined.byteSlice(start, at));
      start = name;
    }
    at = joined.byteIndexOf(",", at + 1);
  }
  __ntsc_array_push_native(cookies, joined.byteSlice(start));
  return cookies;
}

/** Not white space, "=", "," or ";". */
function __ntsc_web_cookie_name(code: number): boolean {
  return code > 32 && code !== 61 && code !== 44 && code !== 59 && code !== 127;
}
