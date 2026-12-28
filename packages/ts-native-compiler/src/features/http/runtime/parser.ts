/**
 * HTTP/1.x message parser with the behavior of llhttp (the parser of Node):
 * the same accepted grammar, the same error codes and reasons and the same
 * error offsets (`bytesParsed`), checked case by case against Node's
 * HTTPParser. Incremental: `execute` takes the bytes of one socket chunk (a
 * byte string), runs the callbacks as it goes and keeps a partial line for the
 * next chunk; `finish` is the end of the stream.
 *
 * Errors are llhttp's code, reason and offset (`errorCode`, `errorReason`,
 * `errorBytes`); the caller builds Node's `Parse Error: <reason>` object.
 *
 * Callbacks: `onMessageBegin()`, `onHeadersComplete()` (the message fields
 * are set; return 1 to skip the body, as Node does for a HEAD response, 2 for
 * an upgrade), `onBody(bytes)` and `onMessageComplete()`. After an upgrade or CONNECT the parser stops at the
 * end of the head (`upgraded`) and `execute` returns how many bytes it used:
 * the rest belongs to the new protocol.
 *
 * Header size (Node's maxHeaderSize) counts the URL, status message, header
 * names and values, like Node's binding: reaching the limit is
 * HPE_HEADER_OVERFLOW, reported at the end of the span or of the chunk.
 */
import { __ntsc_array_pop_native, __ntsc_array_push_native } from "native:ts";

export const __NTSC_HTTP_PARSER_REQUEST = 1;
export const __NTSC_HTTP_PARSER_RESPONSE = 2;

export const __ntsc_http_parser_methods: string[] = [
  "ACL", "BIND", "CHECKOUT", "CONNECT", "COPY", "DELETE", "GET", "HEAD", "LINK", "LOCK", "M-SEARCH", "MERGE",
  "MKACTIVITY", "MKCALENDAR", "MKCOL", "MOVE", "NOTIFY", "OPTIONS", "PATCH", "POST", "PROPFIND", "PROPPATCH",
  "PURGE", "PUT", "QUERY", "REBIND", "REPORT", "SEARCH", "SOURCE", "SUBSCRIBE", "TRACE", "UNBIND", "UNLINK",
  "UNLOCK", "UNSUBSCRIBE",
];

// llhttp's method trie also holds RTSP's: they parse, and an RTSP-only method
// fails at the "/" of "HTTP/" (HPE_INVALID_CONSTANT), as in Node.
const __ntsc_http_parser_rtsp_methods: string[] = [
  "ANNOUNCE", "DESCRIBE", "FLUSH", "GET_PARAMETER", "PAUSE", "PLAY", "RECORD", "REDIRECT", "SET_PARAMETER", "SETUP",
  "TEARDOWN",
];

function __ntsc_http_parser_in(list: string[], text: string, prefix: boolean): boolean {
  let index = 0;
  while (index < list.length) {
    if (prefix ? list[index]!.startsWith(text) : list[index] === text) return true;
    index += 1;
  }
  return false;
}

// States.
const __NTSC_HP_START = 1;
const __NTSC_HP_METHOD = 2;
const __NTSC_HP_SPACES_BEFORE_URL = 3;
const __NTSC_HP_URL = 4;
const __NTSC_HP_AFTER_URL = 5;
const __NTSC_HP_VERSION = 6;
const __NTSC_HP_LINE_CR = 7;
const __NTSC_HP_LINE_LF = 8;
const __NTSC_HP_STATUS = 9;
const __NTSC_HP_REASON = 10;
const __NTSC_HP_HEADER_START = 11;
const __NTSC_HP_HEADER_NAME = 12;
const __NTSC_HP_VALUE_START = 13;
const __NTSC_HP_VALUE = 14;
const __NTSC_HP_VALUE_LF = 15;
const __NTSC_HP_HEADER_LINE_START = 16;
const __NTSC_HP_HEADERS_LF = 17;
const __NTSC_HP_BODY = 18;
const __NTSC_HP_BODY_EOF = 19;
const __NTSC_HP_CHUNK_SIZE = 20;
const __NTSC_HP_CHUNK_EXT = 21;
/** Node's kMaxChunkExtensionsSize. */
const __NTSC_HTTP_MAX_CHUNK_EXTENSIONS = 16384;
const __NTSC_HP_CHUNK_SIZE_LF = 22;
const __NTSC_HP_CHUNK_DATA = 23;
const __NTSC_HP_CHUNK_DATA_CR = 24;
const __NTSC_HP_CHUNK_DATA_LF = 25;
const __NTSC_HP_CLOSED = 26;
const __NTSC_HP_UPGRADED = 27;
const __NTSC_HP_ERROR = 28;
// llhttp's chunk extensions: `;` name [`=` (token | quoted-string)], strict.
const __NTSC_HP_CHUNK_EXT_NAME = 29;
const __NTSC_HP_CHUNK_EXT_VALUE_START = 30;
const __NTSC_HP_CHUNK_EXT_VALUE = 31;
const __NTSC_HP_CHUNK_EXT_QUOTED = 32;
const __NTSC_HP_CHUNK_EXT_QUOTED_ESCAPE = 33;
const __NTSC_HP_CHUNK_EXT_QUOTED_END = 34;

// Kinds of header being read (the ones that frame the message).
const __NTSC_HH_OTHER = 0;
const __NTSC_HH_CONTENT_LENGTH = 1;
const __NTSC_HH_TRANSFER_ENCODING = 2;
const __NTSC_HH_CONNECTION = 3;
const __NTSC_HH_UPGRADE = 4;

function __ntsc_http_is_tchar(code: number): boolean {
  if (code >= 97 && code <= 122) return true; // a-z
  if (code >= 65 && code <= 90) return true; // A-Z
  if (code >= 48 && code <= 57) return true; // 0-9
  // ! # $ % & ' * + - . ^ _ ` | ~
  return code === 33 || code === 35 || code === 36 || code === 37 || code === 38 || code === 39 || code === 42 ||
    code === 43 || code === 45 || code === 46 || code === 94 || code === 95 || code === 96 || code === 124 || code === 126;
}

function __ntsc_http_is_value_char(code: number, lenient: boolean): boolean {
  if (code === 9) return true;
  if (code >= 32 && code !== 127) return true;
  return lenient && code !== 10 && code !== 13 && code !== 0;
}

function __ntsc_http_is_url_char(code: number): boolean {
  return code > 32 && code < 127;
}

function __ntsc_http_hex_value(code: number): number {
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 97 && code <= 102) return code - 87;
  if (code >= 65 && code <= 70) return code - 55;
  return -1;
}

function __ntsc_http_ascii_lower(code: number): number {
  return code >= 65 && code <= 90 ? code + 32 : code;
}

/** `text` equals the lower-case ASCII `lower`, ignoring case. */
function __ntsc_http_equals_ignore_case(text: string, lower: string): boolean {
  if (text.byteLength !== lower.byteLength) return false;
  let index = 0;
  while (index < text.byteLength) {
    if (__ntsc_http_ascii_lower(text.byteAt(index)) !== lower.byteAt(index)) return false;
    index += 1;
  }
  return true;
}

function __ntsc_http_is_ows(code: number): boolean {
  return code === 32 || code === 9;
}

/** Trailing spaces and tabs off (the value as llhttp reports it). */
function __ntsc_http_trim_ows_end(text: string): string {
  let end = text.byteLength;
  while (end > 0 && __ntsc_http_is_ows(text.byteAt(end - 1))) end -= 1;
  return end === text.byteLength ? text : text.byteSlice(0, end);
}

// --- a whole request head at once ----------------------------------------------
//
// These read numbers and bytes only, so they compile to a loop over the bytes, without a call for each one.

/** Where the token that starts at `at` ends. */
function __ntsc_http_token_end(data: string, at: number): number {
  let end = at;
  while (end < data.byteLength && __ntsc_http_is_tchar(data.byteAt(end))) end += 1;
  return end;
}

function __ntsc_http_url_end(data: string, at: number): number {
  let end = at;
  while (end < data.byteLength && __ntsc_http_is_url_char(data.byteAt(end))) end += 1;
  return end;
}

/** Where a header value ends, trailing whitespace included: at its CR, or at a byte it cannot have. */
function __ntsc_http_value_end(data: string, at: number): number {
  let end = at;
  while (end < data.byteLength && __ntsc_http_is_value_char(data.byteAt(end), false)) end += 1;
  return end;
}

function __ntsc_http_skip_ows(data: string, at: number): number {
  let start = at;
  while (start < data.byteLength && __ntsc_http_is_ows(data.byteAt(start))) start += 1;
  return start;
}

function __ntsc_http_trimmed_end(data: string, start: number, end: number): number {
  let last = end;
  while (last > start && __ntsc_http_is_ows(data.byteAt(last - 1))) last -= 1;
  return last;
}

/** CR and LF at `at`. */
function __ntsc_http_line_ends(data: string, at: number): boolean {
  return at + 1 < data.byteLength && data.byteAt(at) === 13 && data.byteAt(at + 1) === 10;
}

/** The bytes of `data` in [start, end) are `text`. */
function __ntsc_http_same_bytes(data: string, start: number, end: number, text: string): boolean {
  if (end - start !== text.byteLength) return false;
  let index = 0;
  while (index < text.byteLength) {
    if (data.byteAt(start + index) !== text.byteAt(index)) return false;
    index += 1;
  }
  return true;
}

/** The minor version of the "HTTP/1.0" or "HTTP/1.1" at `at`, or -1. */
function __ntsc_http_minor_version(data: string, at: number): number {
  if (at + 8 > data.byteLength) return -1;
  // H T T P / 1 .
  if (data.byteAt(at) !== 72 || data.byteAt(at + 1) !== 84 || data.byteAt(at + 2) !== 84 || data.byteAt(at + 3) !== 80) return -1;
  if (data.byteAt(at + 4) !== 47 || data.byteAt(at + 5) !== 49 || data.byteAt(at + 6) !== 46) return -1;
  const minor = data.byteAt(at + 7) - 48;
  return minor === 0 || minor === 1 ? minor : -1;
}

/** 1 to 15 digits. */
function __ntsc_http_is_plain_length(data: string, start: number, end: number): boolean {
  if (end === start || end - start > 15) return false;
  let index = start;
  while (index < end) {
    const code = data.byteAt(index);
    if (code < 48 || code > 57) return false;
    index += 1;
  }
  return true;
}

/** `text`, when the bytes in [start, end) are the same: the messages of a connection repeat most of their head. */
function __ntsc_http_slice_or(data: string, start: number, end: number, text: string | undefined): string {
  if (text !== undefined && __ntsc_http_same_bytes(data, start, end, text)) return text;
  return data.byteSlice(start, end);
}

export class __ntsc_http_Parser {
  kind: number;
  maxHeaderSize: number;
  lenient: boolean;
  state: number;
  /** The error, when `execute`/`finish` failed: llhttp's code and reason, and where (Node's bytesParsed). */
  errorCode: string;
  errorReason: string;
  errorBytes: number;
  /** The partial token or line carried over to the next chunk. */
  token: string;

  method: string;
  url: string;
  statusCode: number;
  statusMessage: string;
  versionMajor: number;
  versionMinor: number;
  headers: string[];
  trailers: string[];
  upgrade: boolean;
  shouldKeepAlive: boolean;
  upgraded: boolean;
  inTrailers: boolean;

  /** The previous message's, to take the same strings again. */
  __ntsc_last_url: string;
  __ntsc_last_headers: string[];

  headerName: string;
  headerKind: number;
  headerSize: number;
  versionText: string;
  statusDigits: number;
  contentLength: number;
  hasContentLength: boolean;
  hasTransferEncoding: boolean;
  chunked: boolean;
  /** The Transfer-Encoding value so far ended with the coding `chunked`. */
  chunkedLast: boolean;
  connectionClose: boolean;
  connectionKeepAlive: boolean;
  connectionUpgrade: boolean;
  hasUpgradeHeader: boolean;
  remaining: number;
  chunkDigits: number;
  /** Bytes of the current chunk's extension names and values (Node's chunk_extensions_nread_). */
  chunkExtensionBytes: number;
  skipBody: boolean;
  /** Offset of the chunk being executed, for callbacks that ask (Node's getCurrentBuffer). */
  cursor: number;

  onMessageBegin: () => void;
  onHeadersComplete: () => number;
  onBody: (bytes: string) => void;
  onMessageComplete: () => void;
  /** `execute` is running: a call from one of its callbacks only queues its bytes. */
  __ntsc_executing: boolean;
  __ntsc_pending: string[];
  /** Freed while executing: it goes back to the pool when `execute` returns. */
  __ntsc_release_pending: boolean;
  __ntsc_pooled: boolean;

  constructor(kind: number) {
    this.kind = kind;
    this.__ntsc_executing = false;
    this.__ntsc_pending = [];
    this.__ntsc_release_pending = false;
    this.__ntsc_pooled = false;
    this.maxHeaderSize = 16384;
    this.lenient = false;
    this.state = __NTSC_HP_START;
    this.errorCode = "";
    this.errorReason = "";
    this.errorBytes = 0;
    this.token = "";
    this.method = "";
    this.url = "";
    this.statusCode = 0;
    this.statusMessage = "";
    this.versionMajor = 1;
    this.versionMinor = 1;
    this.headers = [];
    this.trailers = [];
    this.upgrade = false;
    this.shouldKeepAlive = false;
    this.upgraded = false;
    this.inTrailers = false;
    this.__ntsc_last_url = "";
    this.__ntsc_last_headers = [];
    this.headerName = "";
    this.headerKind = __NTSC_HH_OTHER;
    this.headerSize = 0;
    this.versionText = "";
    this.statusDigits = 0;
    this.contentLength = 0;
    this.hasContentLength = false;
    this.hasTransferEncoding = false;
    this.chunked = false;
    this.chunkedLast = false;
    this.connectionClose = false;
    this.connectionKeepAlive = false;
    this.connectionUpgrade = false;
    this.hasUpgradeHeader = false;
    this.remaining = 0;
    this.chunkDigits = 0;
    this.chunkExtensionBytes = 0;
    this.skipBody = false;
    this.cursor = 0;
    this.onMessageBegin = (): void => {};
    this.onHeadersComplete = (): number => 0;
    this.onBody = (_bytes: string): void => {};
    this.onMessageComplete = (): void => {};
  }

  /** Node's parser.initialize: a fresh parser of `kind` (reused for the next socket). */
  initialize(kind: number, maxHeaderSize: number, lenient: boolean): void {
    this.kind = kind;
    this.maxHeaderSize = maxHeaderSize;
    this.lenient = lenient;
    this.state = __NTSC_HP_START;
    this.errorCode = "";
    this.errorReason = "";
    this.errorBytes = 0;
    this.upgraded = false;
    this.resetMessage();
  }

  resetMessage(): void {
    this.token = "";
    this.method = "";
    this.url = "";
    this.statusCode = 0;
    this.statusMessage = "";
    this.versionMajor = 1;
    this.versionMinor = 1;
    this.headers = [];
    this.trailers = [];
    this.upgrade = false;
    this.shouldKeepAlive = false;
    this.inTrailers = false;
    this.headerName = "";
    this.headerKind = __NTSC_HH_OTHER;
    this.headerSize = 0;
    this.versionText = "";
    this.statusDigits = 0;
    this.contentLength = 0;
    this.hasContentLength = false;
    this.hasTransferEncoding = false;
    this.chunked = false;
    this.chunkedLast = false;
    this.connectionClose = false;
    this.connectionKeepAlive = false;
    this.connectionUpgrade = false;
    this.hasUpgradeHeader = false;
    this.remaining = 0;
    this.chunkDigits = 0;
    this.chunkExtensionBytes = 0;
    this.skipBody = false;
  }

  /**
   * llhttp's chunk extension grammar, strict as in Node: after `;` a name
   * (token, or none before `=`), then `=` and a token or a quoted string (with
   * `\\` escapes); the CR of the chunk size line ends them anywhere a value
   * may end. The names and values of one chunk's extensions (quotes included)
   * are at most kMaxChunkExtensionsSize bytes (Node's on_chunk_extension), else
   * HPE_CHUNK_EXTENSIONS_OVERFLOW.
   */
  chunkExtension(state: number, code: number, index: number): number {
    const counted = (): boolean => {
      this.chunkExtensionBytes += 1;
      return this.chunkExtensionBytes <= __NTSC_HTTP_MAX_CHUNK_EXTENSIONS;
    };
    const overflow = (): number => this.fail("HPE_CHUNK_EXTENSIONS_OVERFLOW", "Chunk extensions overflow", index);
    if (state === __NTSC_HP_CHUNK_EXT) {
      if (__ntsc_http_is_tchar(code)) {
        this.state = __NTSC_HP_CHUNK_EXT_NAME;
        return counted() ? index + 1 : overflow();
      }
      if (code === 61) {
        this.state = __NTSC_HP_CHUNK_EXT_VALUE_START;
        return index + 1;
      }
      if (code === 10) return this.fail("HPE_CR_EXPECTED", "Missing expected CR after chunk extension name", index);
      return this.fail("HPE_STRICT", "Invalid character in chunk extensions", index);
    }
    if (state === __NTSC_HP_CHUNK_EXT_NAME) {
      if (__ntsc_http_is_tchar(code)) return counted() ? index + 1 : overflow();
      if (code === 59) { this.state = __NTSC_HP_CHUNK_EXT; return index + 1; }
      if (code === 61) { this.state = __NTSC_HP_CHUNK_EXT_VALUE_START; return index + 1; }
      if (code === 13) { this.state = __NTSC_HP_CHUNK_SIZE_LF; return index + 1; }
      if (code === 10) return this.fail("HPE_CR_EXPECTED", "Missing expected CR after chunk extension name", index);
      return this.fail("HPE_STRICT", "Invalid character in chunk extensions name", index);
    }
    if (state === __NTSC_HP_CHUNK_EXT_VALUE_START || state === __NTSC_HP_CHUNK_EXT_VALUE) {
      if (__ntsc_http_is_tchar(code)) {
        this.state = __NTSC_HP_CHUNK_EXT_VALUE;
        return counted() ? index + 1 : overflow();
      }
      if (code === 34 && state === __NTSC_HP_CHUNK_EXT_VALUE_START) {
        this.state = __NTSC_HP_CHUNK_EXT_QUOTED;
        return counted() ? index + 1 : overflow();
      }
      if (code === 59) { this.state = __NTSC_HP_CHUNK_EXT; return index + 1; }
      if (code === 13) { this.state = __NTSC_HP_CHUNK_SIZE_LF; return index + 1; }
      if (code === 10) return this.fail("HPE_CR_EXPECTED", "Missing expected CR after chunk extension value", index);
      return this.fail("HPE_STRICT", "Invalid character in chunk extensions value", index);
    }
    if (state === __NTSC_HP_CHUNK_EXT_QUOTED) {
      if (code === 34) {
        this.state = __NTSC_HP_CHUNK_EXT_QUOTED_END;
        return counted() ? index + 1 : overflow();
      }
      if (code === 92) {
        this.state = __NTSC_HP_CHUNK_EXT_QUOTED_ESCAPE;
        return counted() ? index + 1 : overflow();
      }
      // llhttp's qdtext: HTAB and everything from SP up (DEL and obs-text included).
      if (code === 9 || code >= 32) return counted() ? index + 1 : overflow();
      return this.fail("HPE_STRICT", "Invalid character in chunk extensions quoted value", index);
    }
    if (state === __NTSC_HP_CHUNK_EXT_QUOTED_ESCAPE) {
      // quoted-pair: HTAB, SP, VCHAR, obs-text.
      if (code === 9 || (code >= 32 && code !== 127)) {
        this.state = __NTSC_HP_CHUNK_EXT_QUOTED;
        return counted() ? index + 1 : overflow();
      }
      return this.fail("HPE_STRICT", "Invalid quoted-pair in chunk extensions quoted value", index);
    }
    // After the closing quote.
    if (code === 59) { this.state = __NTSC_HP_CHUNK_EXT; return index + 1; }
    if (code === 13) { this.state = __NTSC_HP_CHUNK_SIZE_LF; return index + 1; }
    if (code === 10) return this.fail("HPE_CR_EXPECTED", "Missing expected CR after chunk extension value", index);
    return this.fail("HPE_STRICT", "Invalid character in chunk extensions quote value", index);
  }

  fail(code: string, reason: string, at: number): number {
    this.errorCode = code;
    this.errorReason = reason;
    this.errorBytes = at;
    this.state = __NTSC_HP_ERROR;
    return -1;
  }

  /** Node's TrackHeader: true when the head reached maxHeaderSize. */
  trackHeader(length: number): boolean {
    this.headerSize += length;
    return this.maxHeaderSize > 0 && this.headerSize >= this.maxHeaderSize;
  }

  overflow(at: number): number {
    return this.fail("HPE_HEADER_OVERFLOW", "Header overflow", at);
  }

  /**
   * Parses `data`: the number of bytes used (all of them, or up to the end of
   * an upgrade's head), or -1 with `error` set.
   */
  /**
   * Parses a chunk. A callback can make the socket deliver more data at once
   * (a 'data' listener that pushes into its own stream, test-http-parser-
   * multiple-execute): that nested call queues its bytes, and the outer call
   * parses them after its own chunk, in order, instead of running in the middle
   * of a state change.
   */
  execute(data: string): number {
    if (this.__ntsc_executing) {
      this.__ntsc_pending.push(data);
      return data.byteLength;
    }
    this.__ntsc_executing = true;
    let result = -1;
    try {
      result = this.__ntsc_execute_chunk(data);
      while (result >= 0 && this.__ntsc_pending.length > 0 && this.state !== __NTSC_HP_UPGRADED) {
        const next = this.__ntsc_pending.shift()!;
        if (this.__ntsc_execute_chunk(next) < 0) result = -1;
      }
    } finally {
      this.__ntsc_executing = false;
      this.__ntsc_pending = [];
      if (this.__ntsc_release_pending) {
        this.__ntsc_release_pending = false;
        __ntsc_http_pool_parser(this);
      }
    }
    return result;
  }

  __ntsc_execute_chunk(data: string): number {
    if (this.state === __NTSC_HP_ERROR) return -1;
    if (this.state === __NTSC_HP_UPGRADED) return 0;
    const length = data.byteLength;
    let index = 0;
    while (index < length) {
      const state = this.state;
      const code = data.byteAt(index);
      if (state === __NTSC_HP_BODY) {
        const take = this.remaining < length - index ? this.remaining : length - index;
        this.cursor = index;
        this.onBody(data.byteSlice(index, index + take));
        if (this.state !== __NTSC_HP_BODY) return this.state === __NTSC_HP_ERROR ? -1 : index + take;
        this.remaining -= take;
        index += take;
        if (this.remaining === 0) {
          if (this.messageComplete() < 0) return -1;
          if (this.upgraded) return index;
        }
        continue;
      }
      if (state === __NTSC_HP_BODY_EOF) {
        this.cursor = index;
        this.onBody(data.byteSlice(index));
        return length;
      }
      if (state === __NTSC_HP_CHUNK_DATA) {
        const take = this.remaining < length - index ? this.remaining : length - index;
        this.cursor = index;
        this.onBody(data.byteSlice(index, index + take));
        if (this.state === __NTSC_HP_ERROR) return -1;
        this.remaining -= take;
        index += take;
        if (this.remaining === 0) this.state = __NTSC_HP_CHUNK_DATA_CR;
        continue;
      }
      const whole = state === __NTSC_HP_START && this.kind === __NTSC_HTTP_PARSER_REQUEST && !this.lenient && this.__ntsc_read_head(data, index);
      const step = whole ? this.headersComplete(this.cursor) : this.step(data, index, code);
      if (step < 0) return -1;
      if (this.upgraded) return step;
      index = step;
    }
    // A span still open at the end of the chunk counts toward the header size now.
    if (this.state === __NTSC_HP_URL || this.state === __NTSC_HP_REASON || this.state === __NTSC_HP_HEADER_NAME || this.state === __NTSC_HP_VALUE) {
      if (this.maxHeaderSize > 0 && this.headerSize + this.token.byteLength >= this.maxHeaderSize) return this.overflow(length);
    }
    return length;
  }

  /**
   * Reads the head of a request that is whole in this chunk and has nothing unusual, and leaves `cursor` after its empty line.
   * False, with the message as it was, for anything else: `step` reads the same bytes one at a time, and it alone reports
   * errors, folded lines, Transfer-Encoding, Upgrade and heads near the size limit.
   */
  __ntsc_read_head(data: string, start: number): boolean {
    const methodEnd = __ntsc_http_token_end(data, start);
    let method = "";
    let known = 0;
    while (known < __ntsc_http_parser_methods.length && method === "") {
      const candidate = __ntsc_http_parser_methods[known]!;
      if (__ntsc_http_same_bytes(data, start, methodEnd, candidate)) method = candidate;
      known += 1;
    }
    if (method === "" || methodEnd >= data.byteLength || data.byteAt(methodEnd) !== 32) return false;
    const urlStart = methodEnd + 1;
    const urlEnd = __ntsc_http_url_end(data, urlStart);
    if (urlEnd === urlStart || urlEnd >= data.byteLength || data.byteAt(urlEnd) !== 32) return false;
    const minor = __ntsc_http_minor_version(data, urlEnd + 1);
    if (minor < 0 || !__ntsc_http_line_ends(data, urlEnd + 9)) return false;
    const last = this.__ntsc_last_headers;
    const headers: string[] = [];
    let at = urlEnd + 11;
    let count = 0;
    while (!__ntsc_http_line_ends(data, at)) {
      const nameEnd = __ntsc_http_token_end(data, at);
      if (nameEnd === at || nameEnd >= data.byteLength || data.byteAt(nameEnd) !== 58) return this.__ntsc_forget_head();
      const valueStart = __ntsc_http_skip_ows(data, nameEnd + 1);
      const valueEnd = __ntsc_http_value_end(data, valueStart);
      if (!__ntsc_http_line_ends(data, valueEnd)) return this.__ntsc_forget_head();
      const end = __ntsc_http_trimmed_end(data, valueStart, valueEnd);
      const name = __ntsc_http_slice_or(data, at, nameEnd, last[count]);
      const value = __ntsc_http_slice_or(data, valueStart, end, last[count + 1]);
      const kind = this.classifyHeader(name);
      if (kind !== __NTSC_HH_OTHER) {
        if (kind === __NTSC_HH_TRANSFER_ENCODING || kind === __NTSC_HH_UPGRADE) return this.__ntsc_forget_head();
        if (kind === __NTSC_HH_CONTENT_LENGTH && (this.hasContentLength || !__ntsc_http_is_plain_length(data, valueStart, end))) return this.__ntsc_forget_head();
        if (this.__ntsc_frame(kind, value, valueEnd + 2) < 0) return this.__ntsc_forget_head();
      }
      __ntsc_array_push_native(headers, name);
      __ntsc_array_push_native(headers, value);
      count += 2;
      at = valueEnd + 2;
      // A folded line.
      if (at < data.byteLength && __ntsc_http_is_ows(data.byteAt(at))) return this.__ntsc_forget_head();
    }
    // An upper bound of what `trackHeader` counts.
    if (this.maxHeaderSize > 0 && at - start >= this.maxHeaderSize) return this.__ntsc_forget_head();
    const url = __ntsc_http_slice_or(data, urlStart, urlEnd, this.__ntsc_last_url);
    this.onMessageBegin();
    this.method = method;
    this.url = url;
    this.versionMajor = 1;
    this.versionMinor = minor;
    this.headers = headers;
    this.__ntsc_last_url = url;
    this.__ntsc_last_headers = headers;
    this.cursor = at + 2;
    return true;
  }

  /** What `__ntsc_frame` noted of a head that `step` will read. */
  __ntsc_forget_head(): boolean {
    this.contentLength = 0;
    this.hasContentLength = false;
    this.connectionClose = false;
    this.connectionKeepAlive = false;
    this.connectionUpgrade = false;
    return false;
  }

  /** One byte of the start line, the headers or the chunk framing; the next index, or -1. */
  step(data: string, index: number, code: number): number {
    const state = this.state;
    if (state === __NTSC_HP_START) {
      if (code === 13 || code === 10) return index + 1;
      this.onMessageBegin();
      if (this.kind === __NTSC_HTTP_PARSER_RESPONSE) {
        this.token = "";
        this.state = __NTSC_HP_VERSION;
        return index;
      }
      this.state = __NTSC_HP_METHOD;
      this.token = "";
      return index;
    }
    if (state === __NTSC_HP_METHOD) {
      if (code === 32) {
        if (!this.isMethod(this.token)) return this.fail("HPE_INVALID_METHOD", "Invalid method encountered", index);
        this.method = this.token;
        this.token = "";
        this.state = __NTSC_HP_SPACES_BEFORE_URL;
        return index + 1;
      }
      const next = this.token + data.byteSlice(index, index + 1);
      if (!this.isMethodPrefix(next)) {
        if (this.isMethod(this.token)) return this.fail("HPE_INVALID_METHOD", "Expected space after method", index);
        return this.fail("HPE_INVALID_METHOD", "Invalid method encountered", index);
      }
      this.token = next;
      return index + 1;
    }
    if (state === __NTSC_HP_SPACES_BEFORE_URL) {
      if (code === 32) return index + 1;
      this.state = __NTSC_HP_URL;
      this.token = "";
      return index;
    }
    if (state === __NTSC_HP_URL) {
      let end = index;
      while (end < data.byteLength && __ntsc_http_is_url_char(data.byteAt(end))) end += 1;
      this.token = this.token + data.byteSlice(index, end);
      if (end === data.byteLength) return end;
      const stop = data.byteAt(end);
      if (stop === 32 || stop === 13 || stop === 10) {
        this.url = this.token;
        this.token = "";
        if (this.trackHeader(this.url.byteLength)) return this.overflow(end);
        if (stop === 32) {
          this.state = __NTSC_HP_AFTER_URL;
          return end + 1;
        }
        // HTTP/0.9: no version.
        this.versionMajor = 0;
        this.versionMinor = 9;
        this.state = stop === 13 ? __NTSC_HP_LINE_CR : __NTSC_HP_LINE_LF;
        return stop === 13 ? end + 1 : end;
      }
      return this.fail("HPE_INVALID_URL", "Invalid char in url path", end);
    }
    if (state === __NTSC_HP_AFTER_URL) {
      this.state = __NTSC_HP_VERSION;
      this.token = "";
      return index;
    }
    if (state === __NTSC_HP_VERSION) {
      // "HTTP/" then major "." minor.
      const at = this.token.byteLength;
      if (at < 5) {
        if (code !== "HTTP/".byteAt(at)) return this.fail("HPE_INVALID_CONSTANT", "Expected HTTP/, RTSP/ or ICE/", index);
        if (at === 4 && this.kind !== __NTSC_HTTP_PARSER_RESPONSE && !__ntsc_http_parser_in(__ntsc_http_parser_methods, this.method, false)) {
          return this.fail("HPE_INVALID_CONSTANT", "Invalid method for HTTP/x.x request", index);
        }
        this.token = this.token + data.byteSlice(index, index + 1);
        return index + 1;
      }
      if (at === 5) {
        if (code < 48 || code > 57) return this.fail("HPE_INVALID_VERSION", "Invalid major version", index);
        this.token = this.token + data.byteSlice(index, index + 1);
        return index + 1;
      }
      if (at === 6) {
        if (code !== 46) return this.fail("HPE_INVALID_VERSION", "Expected dot", index);
        this.token = this.token + ".";
        return index + 1;
      }
      if (at === 7) {
        if (code < 48 || code > 57) return this.fail("HPE_INVALID_VERSION", "Invalid minor version", index);
        this.token = this.token + data.byteSlice(index, index + 1);
        return index + 1;
      }
      const major = this.token.byteAt(5) - 48;
      const minor = this.token.byteAt(7) - 48;
      const valid = (major === 1 && (minor === 0 || minor === 1)) || (major === 0 && minor === 9) || (major === 2 && minor === 0);
      if (!valid) return this.fail("HPE_INVALID_VERSION", "Invalid HTTP version", index);
      this.versionMajor = major;
      this.versionMinor = minor;
      this.token = "";
      if (this.kind === __NTSC_HTTP_PARSER_RESPONSE) {
        if (code !== 32) return this.fail("HPE_INVALID_VERSION", "Expected space after version", index);
        this.state = __NTSC_HP_STATUS;
        this.statusDigits = 0;
        this.statusCode = 0;
        return index + 1;
      }
      if (code === 13) {
        this.state = __NTSC_HP_LINE_CR;
        return index + 1;
      }
      return this.fail("HPE_INVALID_VERSION", "Expected CRLF after version", code === 10 ? index + 1 : index);
    }
    if (state === __NTSC_HP_STATUS) {
      if (code >= 48 && code <= 57) {
        if (this.statusDigits === 3) return this.fail("HPE_INVALID_STATUS", "Invalid response status", index);
        this.statusCode = this.statusCode * 10 + (code - 48);
        this.statusDigits += 1;
        return index + 1;
      }
      if (this.statusDigits !== 3) return this.fail("HPE_INVALID_STATUS", "Invalid status code", index);
      if (code === 32) {
        this.state = __NTSC_HP_REASON;
        this.token = "";
        return index + 1;
      }
      if (code === 13) {
        this.state = __NTSC_HP_LINE_CR;
        return index + 1;
      }
      if (code === 10) return this.fail("HPE_CR_EXPECTED", "Missing expected CR after response line", index + 1);
      return this.fail("HPE_INVALID_STATUS", "Invalid response status", index);
    }
    if (state === __NTSC_HP_REASON) {
      let end = index;
      while (end < data.byteLength) {
        const c = data.byteAt(end);
        if (c === 13 || c === 10) break;
        end += 1;
      }
      this.token = this.token + data.byteSlice(index, end);
      if (end === data.byteLength) return end;
      this.statusMessage = this.token;
      this.token = "";
      if (this.trackHeader(this.statusMessage.byteLength)) return this.overflow(end);
      if (data.byteAt(end) === 10) return this.fail("HPE_CR_EXPECTED", "Missing expected CR after response line", end + 1);
      this.state = __NTSC_HP_LINE_CR;
      return end + 1;
    }
    if (state === __NTSC_HP_LINE_CR) {
      if (code !== 10) {
        if (this.kind === __NTSC_HTTP_PARSER_RESPONSE) return this.fail("HPE_STRICT", "Expected LF after CR", index);
        return this.fail("HPE_LF_EXPECTED", "Expected LF after CR", index);
      }
      this.state = __NTSC_HP_HEADER_START;
      return index + 1;
    }
    if (state === __NTSC_HP_LINE_LF) {
      // HTTP/0.9 line ended by a bare LF.
      this.state = __NTSC_HP_HEADER_START;
      return index + 1;
    }
    if (state === __NTSC_HP_HEADER_START || state === __NTSC_HP_HEADER_LINE_START) {
      if (code === 13) {
        this.state = __NTSC_HP_HEADERS_LF;
        return index + 1;
      }
      if (state === __NTSC_HP_HEADER_LINE_START && __ntsc_http_is_ows(code)) {
        // Obsolete line folding: with the lenient flags llhttp takes the line
        // as the previous value's continuation, keeping the whitespace char.
        const list = this.inTrailers ? this.trailers : this.headers;
        if (this.lenient && list.length >= 2) {
          const previous = list[list.length - 1]!;
          __ntsc_array_pop_native(list);
          __ntsc_array_pop_native(list);
          this.token = previous + data.byteSlice(index, index + 1);
          this.state = __NTSC_HP_VALUE;
          return index + 1;
        }
        return this.fail("HPE_INVALID_HEADER_TOKEN", "Unexpected whitespace after header value", index);
      }
      if (code === 10) {
        if (this.lenient) return this.headersComplete(index + 1);
        return this.fail("HPE_INVALID_HEADER_TOKEN", "Invalid header token", index);
      }
      this.state = __NTSC_HP_HEADER_NAME;
      this.token = "";
      return index;
    }
    if (state === __NTSC_HP_HEADER_NAME) {
      let end = index;
      while (end < data.byteLength && __ntsc_http_is_tchar(data.byteAt(end))) end += 1;
      this.token = this.token + data.byteSlice(index, end);
      if (end === data.byteLength) return end;
      if (data.byteAt(end) !== 58 || this.token.byteLength === 0) {
        return this.fail("HPE_INVALID_HEADER_TOKEN", "Invalid header token", end);
      }
      this.headerName = this.token;
      this.token = "";
      if (this.trackHeader(this.headerName.byteLength)) return this.overflow(end);
      this.headerKind = this.classifyHeader(this.headerName);
      // Framing conflicts are found when the value starts, right after the colon.
      if (!this.inTrailers) {
        if (this.headerKind === __NTSC_HH_TRANSFER_ENCODING && this.hasContentLength && !this.lenient) {
          return this.fail("HPE_INVALID_TRANSFER_ENCODING", "Transfer-Encoding can't be present with Content-Length", end + 1);
        }
        if (this.headerKind === __NTSC_HH_CONTENT_LENGTH && this.hasTransferEncoding && !this.lenient) {
          return this.fail("HPE_INVALID_CONTENT_LENGTH", "Content-Length can't be present with Transfer-Encoding", end + 1);
        }
      }
      this.state = __NTSC_HP_VALUE_START;
      return end + 1;
    }
    if (state === __NTSC_HP_VALUE_START) {
      if (__ntsc_http_is_ows(code)) return index + 1;
      if (!this.inTrailers && this.headerKind === __NTSC_HH_CONTENT_LENGTH && this.hasContentLength && code !== 13 && code !== 10) {
        return this.fail("HPE_UNEXPECTED_CONTENT_LENGTH", "Duplicate Content-Length", index);
      }
      if (!this.inTrailers && this.headerKind === __NTSC_HH_TRANSFER_ENCODING && this.chunked && this.kind === __NTSC_HTTP_PARSER_REQUEST && code !== 13 && code !== 10) {
        return this.fail("HPE_INVALID_TRANSFER_ENCODING", "Invalid `Transfer-Encoding` header value", index + 1);
      }
      this.state = __NTSC_HP_VALUE;
      this.token = "";
      return index;
    }
    if (state === __NTSC_HP_VALUE) {
      let end = index;
      while (end < data.byteLength) {
        const c = data.byteAt(end);
        if (c === 13 || c === 10) break;
        if (!__ntsc_http_is_value_char(c, this.lenient)) return this.fail("HPE_INVALID_HEADER_TOKEN", "Invalid header value char", end);
        if (!this.inTrailers && this.headerKind === __NTSC_HH_CONTENT_LENGTH && !this.lenient) {
          const value = this.token.byteLength + (end - index);
          if (!(c >= 48 && c <= 57) && !__ntsc_http_is_ows(c)) return this.fail("HPE_INVALID_CONTENT_LENGTH", "Invalid character in Content-Length", end);
          // Digits after trailing whitespace are a second number.
          if (c >= 48 && c <= 57 && value > 0) {
            const before = end > index ? data.byteAt(end - 1) : this.token.byteAt(this.token.byteLength - 1);
            if (__ntsc_http_is_ows(before)) return this.fail("HPE_INVALID_CONTENT_LENGTH", "Invalid character in Content-Length", end);
          }
        }
        if (!this.inTrailers && this.headerKind === __NTSC_HH_TRANSFER_ENCODING && this.kind === __NTSC_HTTP_PARSER_REQUEST && this.chunkedLast && c === 44 && !this.lenient) {
          return this.fail("HPE_INVALID_TRANSFER_ENCODING", "Invalid `Transfer-Encoding` header value", end + 1);
        }
        if (!this.inTrailers && this.headerKind === __NTSC_HH_TRANSFER_ENCODING) this.trackChunked(this.token + data.byteSlice(index, end + 1));
        end += 1;
      }
      this.token = this.token + data.byteSlice(index, end);
      if (end === data.byteLength) return end;
      if (this.trackHeader(this.token.byteLength)) return this.overflow(end);
      if (data.byteAt(end) === 10) {
        if (!this.lenient) return this.fail("HPE_CR_EXPECTED", "Missing expected CR after header value", end);
        const done = this.headerValueComplete(end + 1);
        if (done < 0) return -1;
        this.state = __NTSC_HP_HEADER_LINE_START;
        return end + 1;
      }
      this.state = __NTSC_HP_VALUE_LF;
      return end + 1;
    }
    if (state === __NTSC_HP_VALUE_LF) {
      if (code !== 10) {
        if (this.lenient) {
          const done = this.headerValueComplete(index);
          if (done < 0) return -1;
          this.state = __NTSC_HP_HEADER_LINE_START;
          return index;
        }
        return this.fail("HPE_LF_EXPECTED", "Missing expected LF after header value", index);
      }
      const done = this.headerValueComplete(index + 1);
      if (done < 0) return -1;
      this.state = __NTSC_HP_HEADER_LINE_START;
      return index + 1;
    }
    if (state === __NTSC_HP_HEADERS_LF) {
      if (code !== 10) return this.fail("HPE_STRICT", "Expected LF after headers", index);
      if (this.inTrailers) return this.messageComplete() < 0 ? -1 : index + 1;
      return this.headersComplete(index + 1);
    }
    if (state === __NTSC_HP_CHUNK_SIZE) {
      const digit = __ntsc_http_hex_value(code);
      if (digit >= 0) {
        this.chunkDigits += 1;
        if (this.chunkDigits > 16) return this.fail("HPE_INVALID_CHUNK_SIZE", "Chunk size overflow", index + 1);
        this.remaining = this.remaining * 16 + digit;
        return index + 1;
      }
      if (this.chunkDigits === 0) return this.fail("HPE_INVALID_CHUNK_SIZE", "Invalid character in chunk size", index);
      // llhttp: only `;` starts the extensions (whitespace is no OWS here).
      if (code === 59) {
        this.state = __NTSC_HP_CHUNK_EXT;
        return index + 1;
      }
      if (code === 13) {
        this.state = __NTSC_HP_CHUNK_SIZE_LF;
        return index + 1;
      }
      if (code === 10) return this.fail("HPE_CR_EXPECTED", "Missing expected CR after chunk size", index + 1);
      return this.fail("HPE_INVALID_CHUNK_SIZE", "Invalid character in chunk size", index);
    }
    if (state >= __NTSC_HP_CHUNK_EXT_NAME && state <= __NTSC_HP_CHUNK_EXT_QUOTED_END || state === __NTSC_HP_CHUNK_EXT) {
      return this.chunkExtension(state, code, index);
    }
    if (state === __NTSC_HP_CHUNK_SIZE_LF) {
      if (code !== 10) return this.fail("HPE_STRICT", "Expected LF after chunk size", index);
      if (this.remaining === 0) {
        // Last chunk: trailers until the empty line.
        this.inTrailers = true;
        this.state = __NTSC_HP_HEADER_START;
        return index + 1;
      }
      this.state = __NTSC_HP_CHUNK_DATA;
      return index + 1;
    }
    if (state === __NTSC_HP_CHUNK_DATA_CR) {
      if (code !== 13) return this.fail("HPE_STRICT", "Expected LF after chunk data", index);
      this.state = __NTSC_HP_CHUNK_DATA_LF;
      return index + 1;
    }
    if (state === __NTSC_HP_CHUNK_DATA_LF) {
      if (code !== 10) return this.fail("HPE_STRICT", "Expected LF after chunk data", index);
      this.state = __NTSC_HP_CHUNK_SIZE;
      this.remaining = 0;
      this.chunkDigits = 0;
      this.chunkExtensionBytes = 0;
      return index + 1;
    }
    if (state === __NTSC_HP_CLOSED) {
      if (code === 13 || code === 10) return index + 1;
      return this.fail("HPE_CLOSED_CONNECTION", "Data after `Connection: close`", index + 1);
    }
    return this.fail("HPE_INTERNAL", "Unexpected state", index);
  }

  isMethod(text: string): boolean {
    return __ntsc_http_parser_in(__ntsc_http_parser_methods, text, false) || __ntsc_http_parser_in(__ntsc_http_parser_rtsp_methods, text, false);
  }

  isMethodPrefix(text: string): boolean {
    return __ntsc_http_parser_in(__ntsc_http_parser_methods, text, true) || __ntsc_http_parser_in(__ntsc_http_parser_rtsp_methods, text, true);
  }

  classifyHeader(name: string): number {
    if (__ntsc_http_equals_ignore_case(name, "content-length")) return __NTSC_HH_CONTENT_LENGTH;
    if (__ntsc_http_equals_ignore_case(name, "transfer-encoding")) return __NTSC_HH_TRANSFER_ENCODING;
    if (__ntsc_http_equals_ignore_case(name, "connection")) return __NTSC_HH_CONNECTION;
    if (__ntsc_http_equals_ignore_case(name, "upgrade")) return __NTSC_HH_UPGRADE;
    return __NTSC_HH_OTHER;
  }

  /** `chunkedLast` for a Transfer-Encoding value read so far: its last coding is `chunked`. */
  trackChunked(value: string): void {
    let end = value.byteLength;
    while (end > 0 && __ntsc_http_is_ows(value.byteAt(end - 1))) end -= 1;
    let start = end;
    while (start > 0 && value.byteAt(start - 1) !== 44) start -= 1;
    while (start < end && __ntsc_http_is_ows(value.byteAt(start))) start += 1;
    this.chunkedLast = __ntsc_http_equals_ignore_case(value.byteSlice(start, end), "chunked");
  }

  /** A header line ended (at `at`, after its LF): record it and its framing meaning. */
  headerValueComplete(at: number): number {
    const value = __ntsc_http_trim_ows_end(this.token);
    this.token = "";
    if (this.inTrailers) {
      __ntsc_array_push_native(this.trailers, this.headerName);
      __ntsc_array_push_native(this.trailers, value);
      return 0;
    }
    __ntsc_array_push_native(this.headers, this.headerName);
    __ntsc_array_push_native(this.headers, value);
    return this.__ntsc_frame(this.headerKind, value, at);
  }

  /** What a header of this kind says of the message's framing. */
  __ntsc_frame(kind: number, value: string, at: number): number {
    if (kind === __NTSC_HH_CONTENT_LENGTH) {
      if (value.byteLength === 0) return this.fail("HPE_INVALID_CONTENT_LENGTH", "Empty Content-Length", at);
      let length = 0;
      let index = 0;
      while (index < value.byteLength) {
        const code = value.byteAt(index);
        if (code < 48 || code > 57) {
          if (this.lenient) break;
          return this.fail("HPE_INVALID_CONTENT_LENGTH", "Invalid character in Content-Length", at);
        }
        length = length * 10 + (code - 48);
        if (length > 9007199254740991) return this.fail("HPE_INVALID_CONTENT_LENGTH", "Content-Length overflow", at);
        index += 1;
      }
      this.contentLength = length;
      this.hasContentLength = true;
    } else if (kind === __NTSC_HH_TRANSFER_ENCODING) {
      this.hasTransferEncoding = true;
      this.trackChunked(value);
      this.chunked = this.chunkedLast;
    } else if (kind === __NTSC_HH_CONNECTION) {
      let start = 0;
      while (start <= value.byteLength) {
        let end = value.byteIndexOf(",", start);
        if (end < 0) end = value.byteLength;
        let a = start;
        let b = end;
        while (a < b && __ntsc_http_is_ows(value.byteAt(a))) a += 1;
        while (b > a && __ntsc_http_is_ows(value.byteAt(b - 1))) b -= 1;
        const token = value.byteSlice(a, b);
        if (__ntsc_http_equals_ignore_case(token, "close")) this.connectionClose = true;
        else if (__ntsc_http_equals_ignore_case(token, "keep-alive")) this.connectionKeepAlive = true;
        else if (__ntsc_http_equals_ignore_case(token, "upgrade")) this.connectionUpgrade = true;
        start = end + 1;
      }
    } else if (kind === __NTSC_HH_UPGRADE) {
      this.hasUpgradeHeader = true;
    }
    return 0;
  }

  /** llhttp_message_needs_eof: the body runs until the connection closes. */
  needsEof(): boolean {
    if (this.kind === __NTSC_HTTP_PARSER_REQUEST) return false;
    const status = this.statusCode;
    if ((status >= 100 && status < 200) || status === 204 || status === 304 || this.skipBody) return false;
    if (this.hasTransferEncoding && !this.chunked) return true;
    if (this.chunked || this.hasContentLength) return false;
    return true;
  }

  /** llhttp_should_keep_alive. */
  keepAlive(): boolean {
    if (this.versionMajor > 0 && this.versionMinor > 0) {
      if (this.connectionClose) return false;
    } else if (!this.connectionKeepAlive) {
      return false;
    }
    return !this.needsEof();
  }

  /** The empty line after the headers (at `at`, past its LF): call back and frame the body. */
  headersComplete(at: number): number {
    const isRequest = this.kind === __NTSC_HTTP_PARSER_REQUEST;
    this.upgrade = isRequest
      ? (this.hasUpgradeHeader && this.connectionUpgrade) || this.method === "CONNECT"
      : this.statusCode === 101;
    this.shouldKeepAlive = this.keepAlive();
    this.cursor = at;
    // The callback returns 1 to skip the body, 2 for an upgrade (skip too); it
    // may also clear `upgrade` (Node's server without an 'upgrade' listener).
    const skip = this.onHeadersComplete();
    if (this.state === __NTSC_HP_ERROR) return -1;
    if (skip === 2) this.upgrade = true;
    this.skipBody = skip === 1 || skip === 2;
    this.shouldKeepAlive = this.keepAlive();
    const hasBody = this.chunked || (this.hasContentLength && this.contentLength > 0);
    if (this.upgrade && (this.method === "CONNECT" || this.skipBody || !hasBody)) {
      if (this.messageComplete() < 0) return -1;
      this.upgraded = true;
      this.state = __NTSC_HP_UPGRADED;
      return at;
    }
    if (this.skipBody) return this.messageComplete() < 0 ? -1 : at;
    if (!isRequest && this.statusCode >= 100 && this.statusCode < 200) return this.messageComplete() < 0 ? -1 : at;
    if (!isRequest && (this.statusCode === 204 || this.statusCode === 304)) return this.messageComplete() < 0 ? -1 : at;
    if (this.chunked) {
      this.state = __NTSC_HP_CHUNK_SIZE;
      this.remaining = 0;
      this.chunkDigits = 0;
      return at;
    }
    if (this.hasTransferEncoding) {
      if (isRequest && !this.lenient) return this.fail("HPE_INVALID_TRANSFER_ENCODING", "Request has invalid `Transfer-Encoding`", at);
      this.state = __NTSC_HP_BODY_EOF;
      return at;
    }
    if (this.hasContentLength) {
      if (this.contentLength === 0) return this.messageComplete() < 0 ? -1 : at;
      this.remaining = this.contentLength;
      this.state = __NTSC_HP_BODY;
      return at;
    }
    if (isRequest || !this.needsEof()) return this.messageComplete() < 0 ? -1 : at;
    this.state = __NTSC_HP_BODY_EOF;
    return at;
  }

  /** The message ended: call back, then the next message of the connection (or the closed state). */
  messageComplete(): number {
    const keepAlive = this.shouldKeepAlive;
    const upgrade = this.upgrade;
    this.onMessageComplete();
    if (this.state === __NTSC_HP_ERROR) return -1;
    if (upgrade) {
      // The rest of the stream is the new protocol's.
      this.upgraded = true;
      this.state = __NTSC_HP_UPGRADED;
      return 0;
    }
    this.resetMessage();
    this.state = keepAlive ? __NTSC_HP_START : __NTSC_HP_CLOSED;
    return 0;
  }

  /** End of the stream: completes a body that runs until EOF; elsewhere mid-message is an error. */
  finish(): boolean {
    const state = this.state;
    // llhttp_finish: "We're in an error state. Don't bother doing anything." — no second error.
    if (state === __NTSC_HP_ERROR) return true;
    if (state === __NTSC_HP_BODY_EOF) {
      return this.messageComplete() >= 0;
    }
    if (state === __NTSC_HP_START || state === __NTSC_HP_CLOSED || state === __NTSC_HP_UPGRADED) return true;
    this.fail("HPE_INVALID_EOF_STATE", "Invalid EOF state", 0);
    return false;
  }
}

/**
 * Node's FreeList of parsers (_http_common.js, 1000 by default): a freed parser
 * is reused by the next request or connection (last in, first out), so a
 * keep-alive socket sees the same parser across its requests.
 */
export const __ntsc_http_parser_pool: { list: __ntsc_http_Parser[]; max: number } = { list: [], max: 1000 };

export function __ntsc_http_alloc_parser(kind: number): __ntsc_http_Parser {
  const list = __ntsc_http_parser_pool.list;
  if (list.length > 0) {
    const parser = list.pop()!;
    parser.__ntsc_pooled = false;
    return parser;
  }
  return new __ntsc_http_Parser(kind);
}

function __ntsc_http_pool_parser(parser: __ntsc_http_Parser): void {
  // cleanParser: the callbacks held the request and the socket.
  parser.onMessageBegin = (): void => {};
  parser.onHeadersComplete = (): number => 0;
  parser.onBody = (_bytes: string): void => {};
  parser.onMessageComplete = (): void => {};
  // Nor does it keep the last request's text (cookies, tokens) while it waits.
  parser.__ntsc_last_url = "";
  parser.__ntsc_last_headers = [];
  if (parser.__ntsc_pooled) return;
  if (__ntsc_http_parser_pool.list.length >= __ntsc_http_parser_pool.max) return;
  parser.__ntsc_pooled = true;
  __ntsc_http_parser_pool.list.push(parser);
}

/** Node's freeParser: the parser goes back to the pool, after `execute` when it is running. */
export function __ntsc_http_release_parser(parser: __ntsc_http_Parser | null | undefined): void {
  if (parser === null || parser === undefined) return;
  if (parser.__ntsc_executing) {
    parser.__ntsc_release_pending = true;
    return;
  }
  __ntsc_http_pool_parser(parser);
}
