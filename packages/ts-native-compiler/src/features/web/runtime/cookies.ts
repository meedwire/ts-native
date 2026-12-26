/**
 * The cookies of a program: RFC 6265bis over one jar in memory, and the
 * CookieStore of the Cookie Store API over the same jar.
 *
 * Woven only when the program names `credentials`, `withCredentials` or
 * `cookieStore`: without it the hooks of cookie-hooks.ts stay empty.
 *
 * A program is no page: it has no origin, so there is no "same site" to
 * compare (SameSite is kept and shown, and does not hold a cookie back), and
 * the store is asked with the address the cookies are for. There is no list of
 * public suffixes: a domain of one label ("com") is refused, "co.uk" is not.
 */
import "native:string";
import { nowMs } from "native:time";
import { __ntsc_array_push_native, __ntsc_json_plain_get_property_api, __ntsc_string_byte_length_native } from "native:ts";
import { __ntsc_url_URL } from "native:url";

/** The longest life of a cookie: 400 days. */
const __NTSC_WEB_COOKIE_LIFE = 34560000000;
const __NTSC_WEB_COOKIE_BYTES = 4096;
const __NTSC_WEB_COOKIE_ATTRIBUTE = 1024;
const __NTSC_WEB_COOKIES_OF_DOMAIN = 180;
const __NTSC_WEB_COOKIES = 3000;

/** Who asks: the parts of an address that decide which cookies go. */
interface __NtscWebCookiePlace {
  host: string;
  path: string;
  secure: boolean;
}

class __NtscWebCookie {
  name: string;
  value: string;
  domain: string;
  /** Only for that very host, not for the ones under it. */
  hostOnly: boolean;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  /** "strict", "lax", "none", or "" when the server said nothing. */
  sameSite: string;
  /** Milliseconds since 1970; -1 lives as long as the program. */
  expires: number;
  created: number;
  used: number;

  constructor(name: string, value: string, place: __NtscWebCookiePlace) {
    this.name = name;
    this.value = value;
    this.domain = place.host;
    this.hostOnly = true;
    this.path = __ntsc_web_cookie_folder(place.path);
    this.secure = false;
    this.httpOnly = false;
    this.sameSite = "";
    this.expires = -1;
    this.created = 0;
    this.used = 0;
  }
}

let __ntsc_web_jar: __NtscWebCookie[] = [];
/** Two cookies of the same millisecond still have an order. */
let __ntsc_web_cookie_turn = 0;

// ---- the address ---------------------------------------------------------------

/** Of an address the URL class already wrote: http(s)/ws(s), no user, host in lower case. */
function __ntsc_web_cookie_place(url: string): __NtscWebCookiePlace {
  const scheme = url.byteIndexOf("://");
  const start = scheme + 3;
  let end = start;
  while (end < url.byteLength) {
    const code = url.byteAt(end);
    if (code === 47 || code === 63 || code === 35) break;
    end += 1;
  }
  let host = url.byteSlice(start, end);
  const colon = host.byteLastIndexOf(":");
  if (colon > host.byteLastIndexOf("]")) host = host.byteSlice(0, colon);
  let stop = end;
  while (stop < url.byteLength && url.byteAt(stop) !== 63 && url.byteAt(stop) !== 35) stop += 1;
  const secure = url.startsWith("https:") || url.startsWith("wss:") || host === "localhost" || host.endsWith(".localhost") ||
    host === "[::1]" || (__ntsc_web_cookie_is_ip(host) && host.startsWith("127."));
  return { host, path: stop > end ? url.byteSlice(end, stop) : "/", secure };
}

/** The default path: up to the last "/", without it. */
function __ntsc_web_cookie_folder(path: string): string {
  const last = path.byteLastIndexOf("/");
  return last <= 0 ? "/" : path.byteSlice(0, last);
}

/** The URL class writes an IPv4 address as four numbers and an IPv6 one in brackets. */
function __ntsc_web_cookie_is_ip(host: string): boolean {
  if (host.startsWith("[")) return true;
  const last = host.byteAt(host.byteLength - 1);
  return last >= 48 && last <= 57 && host.byteLastIndexOf(".") > 0;
}

function __ntsc_web_cookie_in_domain(host: string, domain: string): boolean {
  if (host === domain) return true;
  return host.byteLength > domain.byteLength && host.endsWith(domain) && host.byteAt(host.byteLength - domain.byteLength - 1) === 46 &&
    !__ntsc_web_cookie_is_ip(host);
}

function __ntsc_web_cookie_in_path(path: string, of: string): boolean {
  if (!path.startsWith(of)) return false;
  return path.byteLength === of.byteLength || of.endsWith("/") || path.byteAt(of.byteLength) === 47;
}

function __ntsc_web_cookie_for(cookie: __NtscWebCookie, place: __NtscWebCookiePlace): boolean {
  return (cookie.hostOnly ? cookie.domain === place.host : __ntsc_web_cookie_in_domain(place.host, cookie.domain)) &&
    (place.secure || !cookie.secure) && __ntsc_web_cookie_in_path(place.path, cookie.path);
}

// ---- the date ------------------------------------------------------------------

const __NTSC_WEB_MONTHS = "janfebmaraprmayjunjulaugsepoctnovdec";

function __ntsc_web_cookie_digits(text: string, at: number): number {
  let end = at;
  while (end < text.byteLength && text.byteAt(end) >= 48 && text.byteAt(end) <= 57) end += 1;
  return end - at;
}

/** Days from 1970-01-01 to a day of the Gregorian calendar. */
function __ntsc_web_cookie_days(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const inEra = y - era * 400;
  const inYear = Math.floor((153 * (month > 2 ? month - 3 : month + 9) + 2) / 5) + day - 1;
  return era * 146097 + inEra * 365 + Math.floor(inEra / 4) - Math.floor(inEra / 100) + inYear - 719468;
}

/** The cookie date (section 5.1.1): any order, any separators. NaN when it is not one. */
function __ntsc_web_cookie_date(text: string): number {
  let hour = -1;
  let minute = 0;
  let second = 0;
  let day = -1;
  let month = -1;
  let year = -1;
  let at = 0;
  while (at < text.byteLength) {
    const start = at;
    while (at < text.byteLength && !__ntsc_web_cookie_separator(text.byteAt(at))) at += 1;
    const token = text.byteSlice(start, at);
    at += 1;
    if (token.byteLength === 0) continue;
    const digits = __ntsc_web_cookie_digits(token, 0);
    if (hour < 0 && digits >= 1 && digits <= 2 && token.byteAt(digits) === 58) {
      const minutes = __ntsc_web_cookie_digits(token, digits + 1);
      const next = digits + 1 + minutes;
      const seconds = token.byteAt(next) === 58 ? __ntsc_web_cookie_digits(token, next + 1) : 0;
      if (minutes >= 1 && minutes <= 2 && seconds >= 1 && seconds <= 2) {
        hour = Number(token.byteSlice(0, digits));
        minute = Number(token.byteSlice(digits + 1, next));
        second = Number(token.byteSlice(next + 1, next + 1 + seconds));
        continue;
      }
    }
    if (day < 0 && digits >= 1 && digits <= 2) {
      day = Number(token.byteSlice(0, digits));
      continue;
    }
    if (month < 0 && token.byteLength >= 3) {
      const found = __NTSC_WEB_MONTHS.byteIndexOf(token.byteSlice(0, 3).toLowerCase());
      if (found >= 0 && found % 3 === 0) {
        month = found / 3 + 1;
        continue;
      }
    }
    if (year < 0 && digits >= 2 && digits <= 4) year = Number(token.byteSlice(0, digits));
  }
  if (year >= 70 && year <= 99) year += 1900;
  else if (year >= 0 && year <= 69) year += 2000;
  if (hour < 0 || hour > 23 || minute > 59 || second > 59 || day < 1 || month < 1 || year < 1601) return NaN;
  const long = month === 2 ? (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28)
    : month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
  if (day > long) return NaN;
  return (((__ntsc_web_cookie_days(year, month, day) * 24 + hour) * 60 + minute) * 60 + second) * 1000;
}

function __ntsc_web_cookie_separator(code: number): boolean {
  return code === 9 || (code >= 32 && code <= 47) || (code >= 59 && code <= 64) || (code >= 91 && code <= 96) || (code >= 123 && code <= 126);
}

// ---- the jar ---------------------------------------------------------------------

/** Without the spaces and tabs around it. */
function __ntsc_web_cookie_trim(text: string): string {
  let start = 0;
  let end = text.byteLength;
  while (start < end && (text.byteAt(start) === 32 || text.byteAt(start) === 9)) start += 1;
  while (end > start && (text.byteAt(end - 1) === 32 || text.byteAt(end - 1) === 9)) end -= 1;
  return text.byteSlice(start, end);
}

/** A control character other than a tab. */
function __ntsc_web_cookie_broken(text: string): boolean {
  let index = 0;
  while (index < text.byteLength) {
    const code = text.byteAt(index);
    if ((code < 32 && code !== 9) || code === 127) return true;
    index += 1;
  }
  return false;
}

/** "__Secure-" and "__Host-" promise how the cookie was set. */
function __ntsc_web_cookie_keeps_promise(cookie: __NtscWebCookie): boolean {
  const name = (cookie.name.byteLength > 0 ? cookie.name : cookie.value).toLowerCase();
  const host = name.startsWith("__host-");
  if (!host && !name.startsWith("__secure-")) return true;
  if (cookie.name.byteLength === 0 || !cookie.secure) return false;
  return !host || (cookie.hostOnly && cookie.path === "/");
}

/** Says whose the cookie is. False: it may not be. */
function __ntsc_web_cookie_claim(cookie: __NtscWebCookie, domain: string, place: __NtscWebCookiePlace): boolean {
  let of = domain.toLowerCase();
  if (of.startsWith(".")) of = of.byteSlice(1);
  if (of.byteLength === 0) return true;
  if (!__ntsc_web_cookie_in_domain(place.host, of)) return false;
  // A name of one label is everybody's, unless it is the host itself.
  if (of.byteIndexOf(".") < 0 || __ntsc_web_cookie_is_ip(of)) return of === place.host;
  cookie.domain = of;
  cookie.hostOnly = false;
  return true;
}

/** Puts a cookie in the jar, in the place of the one with the same name, domain and path. False when the rules refuse it. */
function __ntsc_web_cookie_put(cookie: __NtscWebCookie, place: __NtscWebCookiePlace): boolean {
  if (cookie.name.byteLength === 0 && cookie.value.byteLength === 0) return false;
  if (__ntsc_string_byte_length_native(cookie.name) + __ntsc_string_byte_length_native(cookie.value) > __NTSC_WEB_COOKIE_BYTES) return false;
  if (cookie.secure && !place.secure) return false;
  if (cookie.sameSite === "none" && !cookie.secure) return false;
  if (!__ntsc_web_cookie_keeps_promise(cookie)) return false;
  const now = nowMs();
  if (cookie.expires > now + __NTSC_WEB_COOKIE_LIFE) cookie.expires = now + __NTSC_WEB_COOKIE_LIFE;
  __ntsc_web_cookie_turn += 1;
  cookie.created = __ntsc_web_cookie_turn;
  cookie.used = __ntsc_web_cookie_turn;
  const kept: __NtscWebCookie[] = [];
  let ofDomain = 0;
  let index = 0;
  while (index < __ntsc_web_jar.length) {
    const other = __ntsc_web_jar[index]!;
    index += 1;
    if (other.expires >= 0 && other.expires <= now) continue;
    if (other.name === cookie.name) {
      // An address anybody can answer for does not write over a cookie of a safe one.
      if (!place.secure && other.secure && !cookie.secure && __ntsc_web_cookie_in_path(cookie.path, other.path) &&
        (__ntsc_web_cookie_in_domain(cookie.domain, other.domain) || __ntsc_web_cookie_in_domain(other.domain, cookie.domain))) return false;
      if (other.domain === cookie.domain && other.hostOnly === cookie.hostOnly && other.path === cookie.path) {
        cookie.created = other.created;
        continue;
      }
    }
    if (other.domain === cookie.domain) ofDomain += 1;
    __ntsc_array_push_native(kept, other);
  }
  __ntsc_web_jar = kept;
  if (cookie.expires >= 0 && cookie.expires <= now) return true;
  if (ofDomain >= __NTSC_WEB_COOKIES_OF_DOMAIN) __ntsc_web_cookie_drop_oldest(cookie.domain);
  else if (kept.length >= __NTSC_WEB_COOKIES) __ntsc_web_cookie_drop_oldest("");
  __ntsc_array_push_native(__ntsc_web_jar, cookie);
  return true;
}

/** The one nobody used for the longest time, of a domain or of all. */
function __ntsc_web_cookie_drop_oldest(domain: string): void {
  let oldest: __NtscWebCookie | null = null;
  let index = 0;
  while (index < __ntsc_web_jar.length) {
    const cookie = __ntsc_web_jar[index]!;
    if ((domain.byteLength === 0 || cookie.domain === domain) && (oldest === null || cookie.used < oldest.used)) oldest = cookie;
    index += 1;
  }
  __ntsc_web_jar = __ntsc_web_jar.filter((cookie) => cookie !== oldest);
}

/** One Set-Cookie of an answer from `url`. */
export function __ntsc_web_cookies_keep(url: string, line: string): void {
  if (__ntsc_web_cookie_broken(line)) return;
  const place = __ntsc_web_cookie_place(url);
  const parts = line.split(";");
  const pair = parts[0]!;
  const equals = pair.byteIndexOf("=");
  const cookie = new __NtscWebCookie(equals < 0 ? "" : __ntsc_web_cookie_trim(pair.byteSlice(0, equals)), __ntsc_web_cookie_trim(pair.byteSlice(equals + 1)), place);
  let domain = "";
  let age = "";
  let index = 1;
  while (index < parts.length) {
    const part = parts[index]!;
    index += 1;
    const middle = part.byteIndexOf("=");
    const name = __ntsc_web_cookie_trim(middle < 0 ? part : part.byteSlice(0, middle)).toLowerCase();
    const value = middle < 0 ? "" : __ntsc_web_cookie_trim(part.byteSlice(middle + 1));
    if (value.byteLength > __NTSC_WEB_COOKIE_ATTRIBUTE) continue;
    if (name === "expires") {
      const date = __ntsc_web_cookie_date(value);
      if (date === date) cookie.expires = Math.max(date, 0);
    } else if (name === "max-age") {
      const digits = __ntsc_web_cookie_digits(value, value.startsWith("-") ? 1 : 0);
      if (digits > 0 && digits + (value.startsWith("-") ? 1 : 0) === value.byteLength) age = value;
    } else if (name === "domain") domain = value;
    else if (name === "path") cookie.path = value.startsWith("/") ? value : __ntsc_web_cookie_folder(place.path);
    else if (name === "secure") cookie.secure = true;
    else if (name === "httponly") cookie.httpOnly = true;
    else if (name === "samesite") {
      const site = value.toLowerCase();
      cookie.sameSite = site === "strict" || site === "lax" || site === "none" ? site : "";
    }
  }
  // It counts more than Expires, whatever their order.
  if (age.byteLength > 0) cookie.expires = age.startsWith("-") || Number(age) === 0 ? 0 : nowMs() + Math.min(Number(age) * 1000, __NTSC_WEB_COOKIE_LIFE);
  if (__ntsc_web_cookie_claim(cookie, domain, place)) __ntsc_web_cookie_put(cookie, place);
}

/** The cookies for an address, in the order they go: the longest path first, then the oldest. */
function __ntsc_web_cookies_at(place: __NtscWebCookiePlace): __NtscWebCookie[] {
  const now = nowMs();
  const found: __NtscWebCookie[] = [];
  let index = 0;
  while (index < __ntsc_web_jar.length) {
    const cookie = __ntsc_web_jar[index]!;
    index += 1;
    if ((cookie.expires >= 0 && cookie.expires <= now) || !__ntsc_web_cookie_for(cookie, place)) continue;
    let at = found.length;
    __ntsc_array_push_native(found, cookie);
    while (at > 0 && (found[at - 1]!.path.byteLength < cookie.path.byteLength ||
      (found[at - 1]!.path.byteLength === cookie.path.byteLength && found[at - 1]!.created > cookie.created))) {
      found[at] = found[at - 1]!;
      at -= 1;
    }
    found[at] = cookie;
  }
  return found;
}

/** The Cookie header of a request to `url`, or "". */
export function __ntsc_web_cookies_for(url: string): string {
  if (__ntsc_web_jar.length === 0) return "";
  const found = __ntsc_web_cookies_at(__ntsc_web_cookie_place(url));
  __ntsc_web_cookie_turn += 1;
  let line = "";
  let index = 0;
  while (index < found.length) {
    const cookie = found[index]!;
    cookie.used = __ntsc_web_cookie_turn;
    if (index > 0) line = line + "; ";
    line = line + (cookie.name.byteLength > 0 ? cookie.name + "=" + cookie.value : cookie.value);
    index += 1;
  }
  return line;
}

// ---- cookieStore -------------------------------------------------------------------

interface __NtscWebCookieItem {
  name: string;
  value: string;
  domain: string | null;
  path: string;
  expires: number | null;
  secure: boolean;
  sameSite: string;
  httpOnly: boolean;
}

function __ntsc_web_cookie_item(cookie: __NtscWebCookie): __NtscWebCookieItem {
  return {
    name: cookie.name,
    value: cookie.value,
    domain: cookie.hostOnly ? null : cookie.domain,
    path: cookie.path,
    expires: cookie.expires < 0 ? null : cookie.expires,
    secure: cookie.secure,
    sameSite: cookie.sameSite.byteLength > 0 ? cookie.sameSite : "lax",
    httpOnly: cookie.httpOnly,
  };
}

function __ntsc_web_cookie_asked(options: unknown): __NtscWebCookiePlace {
  const url = __ntsc_json_plain_get_property_api<unknown>(options, "url");
  if (url === undefined) throw new TypeError("cookieStore: a program has no address of its own, so `url` is required");
  const address = new __ntsc_url_URL(url instanceof __ntsc_url_URL ? url.href : "" + url);
  if (address.protocol !== "http:" && address.protocol !== "https:") throw new TypeError("cookieStore: " + address.href + " has no cookies");
  return __ntsc_web_cookie_place(address.href);
}

function __ntsc_web_cookie_option(options: unknown, name: string, otherwise: string): string {
  const value = __ntsc_json_plain_get_property_api<unknown>(options, name);
  return value === undefined || value === null ? otherwise : "" + value;
}

export class __ntsc_web_CookieStore {
  get(options: unknown): Promise<__NtscWebCookieItem | null> {
    return this.getAll(options).then((items) => items.length > 0 ? items[0]! : null);
  }

  async getAll(options: unknown): Promise<__NtscWebCookieItem[]> {
    const found = __ntsc_web_cookies_at(__ntsc_web_cookie_asked(options));
    const name = __ntsc_json_plain_get_property_api<unknown>(options, "name");
    const items: __NtscWebCookieItem[] = [];
    let index = 0;
    while (index < found.length) {
      if (name === undefined || found[index]!.name === name) __ntsc_array_push_native(items, __ntsc_web_cookie_item(found[index]!));
      index += 1;
    }
    return items;
  }

  async set(options: unknown): Promise<void> {
    const place = __ntsc_web_cookie_asked(options);
    const name = __ntsc_web_cookie_trim(__ntsc_web_cookie_option(options, "name", ""));
    const value = __ntsc_web_cookie_trim(__ntsc_web_cookie_option(options, "value", ""));
    if (name.byteIndexOf("=") >= 0 || name.byteIndexOf(";") >= 0 || value.byteIndexOf(";") >= 0 || __ntsc_web_cookie_broken(name + value)) {
      throw new TypeError("cookieStore: a name or a value has a character that cookies cannot have");
    }
    const cookie = new __NtscWebCookie(name, value, place);
    const path = __ntsc_web_cookie_option(options, "path", "/");
    if (!path.startsWith("/") || path.byteIndexOf(";") >= 0 || __ntsc_web_cookie_broken(path)) throw new TypeError("cookieStore: a path starts with \"/\"");
    cookie.path = path;
    // What the standard does with the cookies of a page: they are secure whenever the address is.
    cookie.secure = place.secure;
    cookie.httpOnly = __ntsc_json_plain_get_property_api<unknown>(options, "httpOnly") === true;
    cookie.sameSite = __ntsc_web_cookie_option(options, "sameSite", "strict");
    const expires = __ntsc_json_plain_get_property_api<unknown>(options, "expires");
    if (typeof expires === "number") cookie.expires = Math.max(expires, 0);
    if (!__ntsc_web_cookie_claim(cookie, __ntsc_web_cookie_option(options, "domain", ""), place) || !__ntsc_web_cookie_put(cookie, place)) {
      throw new TypeError("cookieStore: the cookie " + name + " is not one that " + place.host + " may have");
    }
  }

  async delete(options: unknown): Promise<void> {
    const place = __ntsc_web_cookie_asked(options);
    const name = __ntsc_web_cookie_option(options, "name", "");
    let domain = __ntsc_web_cookie_option(options, "domain", "").toLowerCase();
    if (domain.startsWith(".")) domain = domain.byteSlice(1);
    const path = __ntsc_web_cookie_option(options, "path", "/");
    __ntsc_web_jar = __ntsc_web_jar.filter((cookie) => cookie.name !== name || cookie.path !== path ||
      !(domain.byteLength === 0 ? cookie.hostOnly && cookie.domain === place.host : !cookie.hostOnly && cookie.domain === domain));
  }

  /** Every cookie, of every address: the end of a session. */
  clear(): void {
    __ntsc_web_jar = [];
  }

  /**
   * The jar as text, for the program to keep where it keeps its secrets. A line
   * is a cookie; tabs part its fields and the value, which may have one, is last.
   */
  save(options?: unknown): string {
    const session = options !== undefined && options !== null && __ntsc_json_plain_get_property_api<unknown>(options, "session") === true;
    const now = nowMs();
    let text = "";
    let index = 0;
    while (index < __ntsc_web_jar.length) {
      const cookie = __ntsc_web_jar[index]!;
      index += 1;
      if (cookie.expires < 0 ? !session : cookie.expires <= now) continue;
      text = text + cookie.domain + "\t" + (cookie.hostOnly ? "h" : "d") + (cookie.secure ? "s" : "-") + (cookie.httpOnly ? "o" : "-") + "\t" +
        cookie.sameSite + "\t" + cookie.expires + "\t" + cookie.path.byteLength + "\t" + cookie.path + cookie.name + "=" + cookie.value + "\n";
    }
    return text;
  }

  /** Puts back what save() gave, over what is here. A line it did not write is left out. */
  restore(text: string): void {
    const now = nowMs();
    const lines = text.split("\n");
    let index = 0;
    while (index < lines.length) {
      const line = lines[index]!;
      index += 1;
      const fields = line.split("\t");
      if (fields.length < 6 || fields[1]!.byteLength !== 3) continue;
      const length = Number(fields[4]);
      const rest = line.byteSlice(fields[0]!.byteLength + fields[1]!.byteLength + fields[2]!.byteLength + fields[3]!.byteLength + fields[4]!.byteLength + 5);
      const equals = rest.byteIndexOf("=", length);
      const expires = Number(fields[3]);
      if (!(length > 0) || equals < 0 || expires !== expires || !rest.startsWith("/") || __ntsc_web_cookie_broken(rest) || (expires >= 0 && expires <= now)) continue;
      const flags = fields[1]!;
      const place = { host: fields[0]!, path: "/", secure: true };
      const cookie = new __NtscWebCookie(rest.byteSlice(length, equals), rest.byteSlice(equals + 1), place);
      cookie.path = rest.byteSlice(0, length);
      cookie.hostOnly = flags.startsWith("h");
      cookie.secure = flags.byteAt(1) === 115;
      cookie.httpOnly = flags.endsWith("o");
      cookie.sameSite = fields[2]!;
      cookie.expires = expires;
      __ntsc_web_cookie_put(cookie, place);
    }
  }
}

export const __ntsc_web_cookie_store = new __ntsc_web_CookieStore();
