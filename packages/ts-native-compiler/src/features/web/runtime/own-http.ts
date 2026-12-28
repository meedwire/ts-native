/**
 * One HTTP/1.1 request (RFC 9110 and 9112) of the program's own client, over
 * native:net and native:tls. The redirects, the cookies and the abort are the
 * caller's (fetch.ts), as with the clients of the other systems.
 *
 * What a server may not do is an error, never a guess: a line that does not
 * end in CRLF, two different lengths, a chunk without a size. The connection
 * serves another request only when both sides said all they had to say.
 */
import "native:string";
import { stringFromByte as __ntsc_web_own_byte } from "native:string";
import { __ntsc_buffer_byte_string, __ntsc_buffer_from_byte_string, __ntsc_buffer_from_native, __ntsc_buffer_view_address } from "native:buffer";
import { foreign } from "native:ffi";
import type { ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_process_set_immediate } from "native:process";
import { clearTimeout as __ntsc_web_own_stop, setTimeout as __ntsc_web_own_wait } from "native:timers";
import type { NativeTimeout } from "native:timers";
import { __ntsc_array_push_native } from "native:ts";
import { __ntsc_url_URL } from "native:url";
import { __ntsc_web_OwnLine, __ntsc_web_OwnPlaces, __ntsc_web_own_post, __ntsc_web_own_say } from "./own-line.ts";
import { WEB_DATA, WEB_END, WEB_ERROR, WEB_HEAD } from "./records.ts";
import { __ntsc_web_is_token } from "./token.ts";
import "./own-inflate.ts";

const __ntsc_web_own_zip = foreign.lib("c");
const __ntsc_web_own_inflate_new = __ntsc_web_own_zip.fn<(gzip: u32) => ptr>("ntsc_web_inflate_new");
const __ntsc_web_own_inflate_free = __ntsc_web_own_zip.fn<(state: ptr) => void>("ntsc_web_inflate_free");
const __ntsc_web_own_inflate = __ntsc_web_own_zip.fn<(state: ptr, box: ptr, input: ptr, length: usize) => u32>("ntsc_web_inflate");

/** Of the headers of an answer, and of the trailers. */
const __NTSC_WEB_OWN_HEAD_LIMIT = 65536;
/** Bytes of a body in each write: the next goes when the system took this one. */
const __NTSC_WEB_OWN_PIECE = 65536;
/** Node's times: for a server that says nothing, and for a connection without use. */
const __NTSC_WEB_OWN_SILENCE = 300000;
const __NTSC_WEB_OWN_IDLE = 4000;
const __NTSC_WEB_OWN_IDLE_MOST = 600000;
const __NTSC_WEB_OWN_IDLE_LINES = 64;

// Where in an answer the reading is.
const __NTSC_WEB_OWN_HEAD = 0;
const __NTSC_WEB_OWN_LENGTH = 1;
const __NTSC_WEB_OWN_TO_END = 2;
const __NTSC_WEB_OWN_SIZE = 3;
const __NTSC_WEB_OWN_SIZE_REST = 4;
const __NTSC_WEB_OWN_SIZE_LF = 5;
const __NTSC_WEB_OWN_CHUNK = 6;
const __NTSC_WEB_OWN_CHUNK_CR = 7;
const __NTSC_WEB_OWN_CHUNK_LF = 8;
const __NTSC_WEB_OWN_TRAILER = 9;
const __NTSC_WEB_OWN_TRAILER_REST = 10;
const __NTSC_WEB_OWN_LAST_LF = 11;
const __NTSC_WEB_OWN_COMPLETE = 12;

/** The value as the bytes of Latin-1, which is what a header has; one that does not fit goes in UTF-8. */
function __ntsc_web_own_latin1(value: string): string {
  let out = "";
  let from = 0;
  let index = 0;
  while (index < value.byteLength) {
    const lead = value.byteAt(index);
    if (lead < 128) {
      index += 1;
      continue;
    }
    if (lead !== 194 && lead !== 195) return value;
    out += value.byteSlice(from, index) + __ntsc_web_own_byte((lead & 3) * 64 + (value.byteAt(index + 1) & 63));
    index += 2;
    from = index;
  }
  return from === 0 ? value : out + value.byteSlice(from);
}

/** The text of bytes of Latin-1. */
function __ntsc_web_own_text(bytes: string): string {
  let out = "";
  let from = 0;
  let index = 0;
  while (index < bytes.byteLength) {
    const code = bytes.byteAt(index);
    if (code >= 128) {
      out += bytes.byteSlice(from, index) + __ntsc_web_own_byte(192 + (code >> 6)) + __ntsc_web_own_byte(128 + (code & 63));
      from = index + 1;
    }
    index += 1;
  }
  return from === 0 ? bytes : out + bytes.byteSlice(from);
}

/** Without the spaces and tabs around it. */
function __ntsc_web_own_trim(text: string): string {
  let start = 0;
  let end = text.byteLength;
  while (start < end && (text.byteAt(start) === 32 || text.byteAt(start) === 9)) start += 1;
  while (end > start && (text.byteAt(end - 1) === 32 || text.byteAt(end - 1) === 9)) end -= 1;
  return text.byteSlice(start, end);
}

/** A length in decimal, the same however many times it was said; -1: it is not one. */
function __ntsc_web_own_length(value: string): number {
  const said = value.split(",");
  let length = -1;
  let index = 0;
  while (index < said.length) {
    const digits = __ntsc_web_own_trim(said[index]!);
    if (digits.byteLength === 0 || digits.byteLength > 15) return -1;
    let number = 0;
    let at = 0;
    while (at < digits.byteLength) {
      const digit = digits.byteAt(at) - 48;
      if (digit < 0 || digit > 9) return -1;
      number = number * 10 + digit;
      at += 1;
    }
    if (length >= 0 && length !== number) return -1;
    length = number;
    index += 1;
  }
  return length;
}

/** The milliseconds a `Keep-Alive: timeout=N` gives, less one second for the way; the usual without one. */
function __ntsc_web_own_idle_of(value: string): number {
  const parts = value.toLowerCase().split(",");
  let index = 0;
  while (index < parts.length) {
    const part = __ntsc_web_own_trim(parts[index]!);
    if (part.startsWith("timeout=")) {
      const seconds = __ntsc_web_own_length(part.byteSlice(8));
      if (seconds >= 0) return Math.min(seconds * 1000 - 1000, __NTSC_WEB_OWN_IDLE_MOST);
    }
    index += 1;
  }
  return __NTSC_WEB_OWN_IDLE;
}

/** The connections without use of one origin. */
interface __NtscWebOwnIdle {
  origin: string;
  lines: __NtscWebOwnHttpLine[];
}

const __ntsc_web_own_idle: __NtscWebOwnIdle[] = [];
const __ntsc_web_own_exchanges = new __ntsc_web_OwnPlaces<__NtscWebOwnExchange>();

class __NtscWebOwnHttpLine extends __ntsc_web_OwnLine {
  origin: string;
  owner: __NtscWebOwnExchange | null;
  /** Answers that came whole. */
  served: number;
  resting: NativeTimeout | null;

  constructor(origin: string, host: string, port: number, secure: boolean) {
    super(host, port, secure);
    this.origin = origin;
    this.owner = null;
    this.served = 0;
    this.resting = null;
  }

  opened(): void {
    if (this.owner !== null) this.owner.write();
  }

  came(chunk: Uint8Array): void {
    if (this.owner !== null && this.owner.begun) this.owner.came(chunk);
    // Nobody asked for this: whatever it answers, it is not the next request.
    else this.lose(null);
  }

  lost(error: Error | null): void {
    this.wake();
    this.socket.destroy();
    if (this.owner !== null) this.owner.lost(error);
  }

  drop(): void {
    this.wake();
    super.drop();
  }

  /** Waits for another request to the same origin. */
  rest(time: number): void {
    const index = __ntsc_web_own_idle.findIndex((entry) => entry.origin === this.origin);
    let idle = index < 0 ? null : __ntsc_web_own_idle[index]!;
    if (time <= 0 || (idle !== null && idle.lines.length >= __NTSC_WEB_OWN_IDLE_LINES)) {
      this.drop();
      return;
    }
    if (idle === null) {
      idle = { origin: this.origin, lines: [] };
      __ntsc_web_own_idle.push(idle);
    }
    idle.lines.push(this);
    this.socket.resume();
    // It does not hold the program, which only looks at the ones that do when there is none (the loop of native:process).
    this.socket.unref();
    this.resting = __ntsc_web_own_wait((): void => { this.drop(); }, time);
    this.resting.unref();
  }

  /** It is no longer among those without use. */
  wake(): void {
    if (this.resting === null) return;
    __ntsc_web_own_stop(this.resting);
    this.resting = null;
    const index = __ntsc_web_own_idle.findIndex((entry) => entry.origin === this.origin);
    if (index < 0) return;
    const idle = __ntsc_web_own_idle[index]!;
    idle.lines = idle.lines.filter((line) => line !== this);
    if (idle.lines.length === 0) __ntsc_web_own_idle.splice(index, 1);
  }
}

/** The one used last, which is the one the server is less likely to be about to end. */
function __ntsc_web_own_idle_line(origin: string): __NtscWebOwnHttpLine | null {
  const index = __ntsc_web_own_idle.findIndex((entry) => entry.origin === origin);
  if (index < 0) return null;
  const lines = __ntsc_web_own_idle[index]!.lines;
  const line = lines[lines.length - 1]!;
  line.wake();
  line.socket.ref();
  return line;
}

class __NtscWebOwnExchange {
  box: number;
  method: string;
  url: __ntsc_url_URL;
  /** The lines of the request, and its body. */
  asked: string;
  body: Uint8Array | null;
  line: __NtscWebOwnHttpLine | null;
  /** Bytes of the body given to the system; `wrote`: all that was to be said was. */
  sent: number;
  wrote: boolean;
  /** The request went, or part of it. */
  begun: boolean;
  /** Something of the answer came. */
  answered: boolean;
  silence: NativeTimeout | null;

  mode: number;
  text: string;
  /** Of the body or of the chunk still to come; the size being read. */
  left: number;
  digits: number;
  extra: number;
  keeps: boolean;
  idle: number;
  inflater: number;

  constructor(box: number, method: string, url: __ntsc_url_URL, headers: string[], body: Uint8Array | null) {
    this.box = box;
    this.method = method;
    this.url = url;
    this.asked = "";
    this.body = body;
    this.line = null;
    this.sent = 0;
    this.wrote = false;
    this.begun = false;
    this.answered = false;
    this.silence = null;
    this.mode = __NTSC_WEB_OWN_HEAD;
    this.text = "";
    this.left = 0;
    this.digits = 0;
    this.extra = 0;
    this.keeps = false;
    this.idle = 0;
    this.inflater = 0;
    this.asked = this.ask(headers);
  }

  ask(headers: string[]): string {
    let accept = true;
    let agent = true;
    let packed = true;
    let lines = this.method + " " + this.url.pathname + this.url.search + " HTTP/1.1\r\nhost: " + this.url.host + "\r\nconnection: keep-alive\r\n";
    let index = 0;
    while (index + 1 < headers.length) {
      const name = headers[index]!;
      if (name === "accept") accept = false;
      else if (name === "user-agent") agent = false;
      else if (name === "range") packed = false;
      lines += name + ": " + __ntsc_web_own_latin1(headers[index + 1]!) + "\r\n";
      index += 2;
    }
    if (accept) lines += "accept: */*\r\n";
    if (agent) lines += "user-agent: ts-native\r\n";
    // Part of a packed body cannot be unpacked.
    lines += packed ? "accept-encoding: gzip, deflate\r\n" : "accept-encoding: identity\r\n";
    if (this.body !== null) lines += "content-length: " + this.body.length + "\r\n";
    else if (this.method === "POST" || this.method === "PUT" || this.method === "PATCH") lines += "content-length: 0\r\n";
    return lines + "\r\n";
  }

  start(reuse: boolean): void {
    const secure = this.url.protocol === "https:";
    const host: string = this.url.hostname;
    const origin = this.url.protocol + this.url.host;
    let line = reuse ? __ntsc_web_own_idle_line(origin) : null;
    if (line === null) {
      line = new __NtscWebOwnHttpLine(origin, host.startsWith("[") ? host.byteSlice(1, host.byteLength - 1) : host,
        this.url.port.length > 0 ? Number(this.url.port) : secure ? 443 : 80, secure);
    }
    line.owner = this;
    this.line = line;
    if (!line.ready) return;
    // The server may have ended it while nobody looked: a turn of the loop tells, before a request that cannot go twice is sent.
    __ntsc_process_set_immediate((): void => { if (this.line === line && !line.over) this.write(); }, []);
  }

  write(): void {
    this.begun = true;
    this.sent = 0;
    this.listen();
    const body = this.body;
    if (body !== null && body.length > 0) {
      this.sent = Math.min(body.length, __NTSC_WEB_OWN_PIECE);
      this.give(__ntsc_buffer_from_byte_string(this.asked + __ntsc_buffer_byte_string(body.subarray(0, this.sent))));
    } else this.give(__ntsc_buffer_from_byte_string(this.asked));
  }

  give(bytes: Uint8Array): void {
    const line = this.line;
    if (line === null) return;
    line.socket.write(bytes, (error?: unknown): void => {
      if (this.line !== line || (error !== undefined && error !== null)) return;
      this.listen();
      const body = this.body;
      if (body === null || this.sent >= body.length) {
        this.wrote = true;
        return;
      }
      const from = this.sent;
      this.sent = Math.min(body.length, from + __NTSC_WEB_OWN_PIECE);
      this.give(body.subarray(from, this.sent));
    });
  }

  /** The server has all its time again. */
  listen(): void {
    if (this.silence !== null) {
      this.silence.refresh();
      return;
    }
    this.silence = __ntsc_web_own_wait((): void => {
      this.silence = null;
      // It is the program that does not read.
      if (this.line !== null && this.line.socket.isPaused()) this.listen();
      else this.fail("the server said nothing for " + __NTSC_WEB_OWN_SILENCE / 1000 + " seconds");
    }, __NTSC_WEB_OWN_SILENCE);
    this.silence.unref();
  }

  /** Lets go of everything but the connection, which it returns. */
  leave(): __NtscWebOwnHttpLine | null {
    if (this.silence !== null) __ntsc_web_own_stop(this.silence);
    this.silence = null;
    if (this.inflater !== 0) __ntsc_web_own_inflate_free(this.inflater);
    this.inflater = 0;
    this.body = null;
    this.mode = __NTSC_WEB_OWN_COMPLETE;
    __ntsc_web_own_exchanges.drop(this.box);
    const line = this.line;
    this.line = null;
    if (line !== null) line.owner = null;
    return line;
  }

  fail(why: string): void {
    if (this.line === null) return;
    __ntsc_web_own_say(this.box, WEB_ERROR, 0, why);
    this.close();
  }

  close(): void {
    const line = this.leave();
    if (line !== null) line.drop();
  }

  finish(reusable: boolean): void {
    __ntsc_web_own_say(this.box, WEB_END, 0, "");
    const rests = reusable && this.keeps && this.wrote;
    const line = this.leave();
    if (line === null) return;
    line.served += 1;
    if (rests && !line.over) line.rest(this.idle);
    else line.drop();
  }

  lost(error: Error | null): void {
    const line = this.line;
    if (line === null) return;
    if (this.mode === __NTSC_WEB_OWN_TO_END && error === null) {
      this.finish(false);
      return;
    }
    // The server ended a connection without use at the same time that this request took it (RFC 9110, 9.2.2).
    const method = this.method;
    const repeats = method === "GET" || method === "HEAD" || method === "OPTIONS" || method === "PUT" || method === "DELETE";
    if (!this.answered && line.served > 0 && (repeats || !this.begun)) {
      line.owner = null;
      this.begun = false;
      this.wrote = false;
      this.start(false);
      return;
    }
    this.fail(error === null ? "other side closed" : error.message);
  }

  came(chunk: Uint8Array): void {
    this.answered = true;
    this.listen();
    let at = 0;
    while (at < chunk.length && this.mode !== __NTSC_WEB_OWN_COMPLETE) {
      if (this.mode === __NTSC_WEB_OWN_HEAD) at = this.head(chunk, at);
      else if (this.mode === __NTSC_WEB_OWN_LENGTH || this.mode === __NTSC_WEB_OWN_CHUNK) {
        const count = Math.min(this.left, chunk.length - at);
        if (!this.data(chunk, at, count)) return;
        at += count;
        this.left -= count;
        if (this.left === 0) this.mode = this.mode === __NTSC_WEB_OWN_CHUNK ? __NTSC_WEB_OWN_CHUNK_CR : __NTSC_WEB_OWN_COMPLETE;
      } else if (this.mode === __NTSC_WEB_OWN_TO_END) {
        if (!this.data(chunk, at, chunk.length - at)) return;
        at = chunk.length;
      } else {
        if (!this.framing(chunk[at]!)) {
          this.fail("a chunk of the answer is not well formed");
          return;
        }
        at += 1;
      }
    }
    // Without a line it failed, and that was told.
    if (this.mode === __NTSC_WEB_OWN_COMPLETE && this.line !== null) this.finish(at === chunk.length);
  }

  data(chunk: Uint8Array, at: number, count: number): boolean {
    const address = __ntsc_buffer_view_address(chunk) + at;
    const state = this.inflater === 0
      ? __ntsc_web_own_post(this.box, WEB_DATA, 0, address, count)
      : __ntsc_web_own_inflate(this.inflater, this.box, address, count);
    if (state === 2) {
      this.fail("the packed body of the answer is broken");
      return false;
    }
    if (state === 1 && this.line !== null) this.line.socket.pause();
    return true;
  }

  /** One byte of what goes around the chunks. */
  framing(byte: number): boolean {
    if (this.mode === __NTSC_WEB_OWN_SIZE) {
      const lower = byte | 32;
      const digit = byte >= 48 && byte <= 57 ? byte - 48 : lower >= 97 && lower <= 102 ? lower - 87 : -1;
      if (digit >= 0) {
        this.digits += 1;
        this.left = this.left * 16 + digit;
        return this.digits <= 13;
      }
      if (this.digits === 0) return false;
      if (byte === 13) this.mode = __NTSC_WEB_OWN_SIZE_LF;
      else if (byte === 59 || byte === 32 || byte === 9) this.mode = __NTSC_WEB_OWN_SIZE_REST;
      else return false;
    } else if (this.mode === __NTSC_WEB_OWN_SIZE_REST || this.mode === __NTSC_WEB_OWN_TRAILER_REST) {
      this.extra += 1;
      if (byte === 0 || byte === 10 || this.extra > __NTSC_WEB_OWN_HEAD_LIMIT) return false;
      if (byte === 13) this.mode = __NTSC_WEB_OWN_SIZE_LF;
    } else if (this.mode === __NTSC_WEB_OWN_SIZE_LF) {
      if (byte !== 10) return false;
      this.digits = 0;
      this.mode = this.left === 0 ? __NTSC_WEB_OWN_TRAILER : __NTSC_WEB_OWN_CHUNK;
    } else if (this.mode === __NTSC_WEB_OWN_CHUNK_CR) {
      if (byte !== 13) return false;
      this.mode = __NTSC_WEB_OWN_CHUNK_LF;
    } else if (this.mode === __NTSC_WEB_OWN_CHUNK_LF) {
      if (byte !== 10) return false;
      this.mode = __NTSC_WEB_OWN_SIZE;
    } else if (this.mode === __NTSC_WEB_OWN_TRAILER) {
      // A trailer is read and forgotten, as in every fetch.
      if (byte === 13) this.mode = __NTSC_WEB_OWN_LAST_LF;
      else if (byte === 0 || byte === 10) return false;
      else this.mode = __NTSC_WEB_OWN_TRAILER_REST;
    } else {
      if (byte !== 10) return false;
      this.mode = __NTSC_WEB_OWN_COMPLETE;
    }
    return true;
  }

  /** Takes the lines of the answer as far as the chunk goes. Returns where it stopped. */
  head(chunk: Uint8Array, at: number): number {
    const before = this.text.byteLength;
    this.text = this.text + __ntsc_buffer_byte_string(chunk.subarray(at));
    const end = this.text.byteIndexOf("\r\n\r\n", before > 3 ? before - 3 : 0);
    if (end > __NTSC_WEB_OWN_HEAD_LIMIT || (end < 0 && this.text.byteLength > __NTSC_WEB_OWN_HEAD_LIMIT)) {
      this.fail("the headers of the answer are too long");
      return chunk.length;
    }
    if (end < 0) return chunk.length;
    const text = this.text.byteSlice(0, end);
    this.text = "";
    const why = this.answer(text);
    if (why.byteLength > 0) this.fail(why);
    return at + end + 4 - before;
  }

  /** Reads the status and the headers. Returns what is wrong with them. */
  answer(text: string): string {
    let index = 0;
    while (index < text.byteLength) {
      const code = text.byteAt(index);
      if (code === 0 || code === 10 || (code === 13 && text.byteAt(index + 1) !== 10)) return "a line of the answer is not well formed";
      index += code === 13 ? 2 : 1;
    }
    const lines = text.split("\r\n");
    const first = lines[0]!;
    let status = 0;
    index = 9;
    while (index < 12) {
      const digit = first.byteLength > index ? first.byteAt(index) - 48 : -1;
      if (digit < 0 || digit > 9) return "the answer is not HTTP/1.1";
      status = status * 10 + digit;
      index += 1;
    }
    const old = first.startsWith("HTTP/1.0 ");
    if ((!old && !first.startsWith("HTTP/1.1 ")) || status < 100 || (first.byteLength > 12 && first.byteAt(12) !== 32)) return "the answer is not HTTP/1.1";

    const names: string[] = [];
    const values: string[] = [];
    index = 1;
    while (index < lines.length) {
      const line = lines[index]!;
      const lead = line.byteAt(0);
      if (lead === 32 || lead === 9) {
        // The rest of the line before (RFC 9112, 5.2).
        if (names.length === 0) return "a header of the answer is not well formed";
        values[values.length - 1] = __ntsc_web_own_trim(values[values.length - 1]! + " " + __ntsc_web_own_trim(line));
      } else {
        const colon = line.byteIndexOf(":");
        const name = colon < 0 ? "" : line.byteSlice(0, colon);
        if (!__ntsc_web_is_token(name)) return "a header of the answer is not well formed";
        __ntsc_array_push_native(names, name.toLowerCase());
        __ntsc_array_push_native(values, __ntsc_web_own_trim(line.byteSlice(colon + 1)));
      }
      index += 1;
    }
    if (status === 101) return "the server changed to another protocol";
    // More comes after it.
    if (status < 200) return "";

    let coding = "";
    let length = "";
    let connection = "";
    let kept = "";
    let packing = "";
    let record = "";
    index = 0;
    while (index < names.length) {
      const name = names[index]!;
      const value = values[index]!;
      if (name === "transfer-encoding") coding = coding.byteLength === 0 ? value : coding + "," + value;
      else if (name === "content-length") length = length.byteLength === 0 ? value + "," + value : length + "," + value;
      else if (name === "connection") connection = connection + "," + value;
      else if (name === "keep-alive") kept = value;
      else if (name === "content-encoding") packing = packing.byteLength === 0 ? value : packing + "," + value;
      record = record + name + "\0" + __ntsc_web_own_text(value) + "\0";
      index += 1;
    }
    let ends = old;
    const tokens = connection.toLowerCase().split(",");
    index = 0;
    while (index < tokens.length) {
      const token = __ntsc_web_own_trim(tokens[index]!);
      if (token === "close") ends = true;
      else if (token === "keep-alive" && old && !connection.toLowerCase().includes("close")) ends = false;
      index += 1;
    }
    this.keeps = !ends;
    this.idle = __ntsc_web_own_idle_of(kept);
    this.left = 0;
    if (this.method === "HEAD" || status === 204 || status === 304) this.mode = __NTSC_WEB_OWN_COMPLETE;
    else if (coding.byteLength > 0) {
      if (coding.toLowerCase() !== "chunked") return "the answer has a transfer coding that nobody asked for";
      // A length besides the chunks is how two servers are made to disagree (RFC 9112, 6.3).
      if (length.byteLength > 0 || old) this.keeps = false;
      this.mode = __NTSC_WEB_OWN_SIZE;
    } else if (length.byteLength > 0) {
      this.left = __ntsc_web_own_length(length);
      if (this.left < 0) return "the length of the answer is not one";
      this.mode = this.left === 0 ? __NTSC_WEB_OWN_COMPLETE : __NTSC_WEB_OWN_LENGTH;
    } else {
      this.mode = __NTSC_WEB_OWN_TO_END;
      this.keeps = false;
    }
    const packer = packing.toLowerCase();
    if (this.mode !== __NTSC_WEB_OWN_COMPLETE && (packer === "gzip" || packer === "x-gzip" || packer === "deflate")) {
      this.inflater = mem.addr(__ntsc_web_own_inflate_new(packer === "deflate" ? 0 : 1));
      if (this.inflater === 0) return "Array buffer allocation failed";
    }
    __ntsc_web_own_say(this.box, WEB_HEAD, status, record);
    return "";
  }
}

/** Starts the request; its answer comes to `box`. `length` is -1 when there is no body. */
export function __ntsc_web_own_open(box: number, method: string, url: string, headers: string[], address: number, length: number): void {
  const exchange = new __NtscWebOwnExchange(box, method, new __ntsc_url_URL(url), headers, length < 0 ? null : __ntsc_buffer_from_native(address, length));
  __ntsc_web_own_exchanges.put(box, exchange);
  exchange.start(true);
}

export function __ntsc_web_own_resume(box: number): void {
  const exchange = __ntsc_web_own_exchanges.of(box);
  if (exchange !== null && exchange.line !== null) exchange.line.socket.resume();
}

/** Whether the program waits for what is to come. */
export function __ntsc_web_own_hold(box: number, waits: boolean): void {
  const exchange = __ntsc_web_own_exchanges.of(box);
  if (exchange === null || exchange.line === null) return;
  if (waits) exchange.line.socket.ref();
  else exchange.line.socket.unref();
}

export function __ntsc_web_own_close(box: number): void {
  const exchange = __ntsc_web_own_exchanges.of(box);
  if (exchange !== null) exchange.close();
}
