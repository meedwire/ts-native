/**
 * native:url — Node's url module: the legacy API (`url.parse`, `url.format`,
 * `url.resolve`, `Url`) with Node's algorithm and `urlToHttpOptions`, over the
 * WHATWG classes of whatwg.ts. Top-level names carry the __ntsc_url_ prefix
 * (runtime names are global) and are exported as Node's.
 */
import { __ntsc_array_push_native, __ntsc_json_object_keys_api, __ntsc_json_plain_get_property_api, __ntsc_json_plain_set_property_api } from "native:ts";
import { __ntsc_querystring_parse, __ntsc_querystring_stringify } from "native:querystring";
import {
  __ntsc_url_type_error, __ntsc_url_is_alpha, __ntsc_url_is_digit, __ntsc_url_percent, __ntsc_url_percent_decode, __ntsc_url_encode_set, __ntsc_url_URLSearchParams, __ntsc_url_push_path, __ntsc_url_join_path, __ntsc_url_URL,
} from "./whatwg.ts";

// --- legacy url.parse / format / resolve -------------------------------------------

function __ntsc_url_slashed_protocol(protocol: string): boolean {
  return protocol === "http" || protocol === "http:" || protocol === "https" || protocol === "https:" ||
    protocol === "ftp" || protocol === "ftp:" || protocol === "gopher" || protocol === "gopher:" ||
    protocol === "file" || protocol === "file:" || protocol === "ws" || protocol === "ws:" ||
    protocol === "wss" || protocol === "wss:";
}

function __ntsc_url_hostless_protocol(protocol: string): boolean {
  return protocol === "javascript" || protocol === "javascript:";
}

/** Characters url.parse escapes in the path, query and hash (Node's autoEscape). */
function __ntsc_url_auto_escape(text: string): string {
  let out = "";
  let index = 0;
  while (index < text.byteLength) {
    const code = text.byteAt(index);
    if (code === 9 || code === 10 || code === 13 || code === 32 || code === 34 || code === 39 || code === 60 ||
      code === 62 || code === 92 || code === 94 || code === 96 || code === 123 || code === 124 || code === 125) {
      out = out + __ntsc_url_percent(code);
    } else {
      out = out + text.byteSlice(index, index + 1);
    }
    index += 1;
  }
  return out;
}

function __ntsc_url_is_host_char(code: number): boolean {
  return __ntsc_url_is_alpha(code) || __ntsc_url_is_digit(code) || code === 45 || code === 46 || code === 43 ||
    code === 95 || code >= 128;
}

class __ntsc_url_Url {
  protocol: string | null;
  slashes: boolean | null;
  auth: string | null;
  host: string | null;
  port: string | null;
  hostname: string | null;
  hash: string | null;
  search: string | null;
  query: string | __NtscUrlQuery | null;
  pathname: string | null;
  path: string | null;
  href: string | null;

  constructor() {
    this.protocol = null;
    this.slashes = null;
    this.auth = null;
    this.host = null;
    this.port = null;
    this.hostname = null;
    this.hash = null;
    this.search = null;
    this.query = null;
    this.pathname = null;
    this.path = null;
    this.href = null;
  }

  parse(url: string, parseQueryString: boolean, slashesDenoteHost: boolean): __ntsc_url_Url {
    // Trim, and turn backslashes before the query into slashes.
    let start = 0;
    let end = url.byteLength;
    while (start < end && url.byteAt(start) <= 32) start += 1;
    while (end > start && url.byteAt(end - 1) <= 32) end -= 1;
    let rest = "";
    let inQuery = false;
    let index = start;
    while (index < end) {
      const code = url.byteAt(index);
      if (code === 63 || code === 35) inQuery = true;
      rest = rest + (!inQuery && code === 92 ? "/" : url.byteSlice(index, index + 1));
      index += 1;
    }

    // Protocol.
    let lowerProto = "";
    let protoEnd = 0;
    while (protoEnd < rest.byteLength) {
      const code = rest.byteAt(protoEnd);
      if (!(__ntsc_url_is_alpha(code) || __ntsc_url_is_digit(code) || code === 43 || code === 45 || code === 46)) break;
      protoEnd += 1;
    }
    if (protoEnd > 0 && protoEnd < rest.byteLength && rest.byteAt(protoEnd) === 58) {
      lowerProto = rest.byteSlice(0, protoEnd + 1).toLowerCase();
      this.protocol = lowerProto;
      rest = rest.byteSlice(protoEnd + 1);
    }

    // `//` introduces a host for a protocol that has one (or when asked to).
    let slashes = false;
    if (slashesDenoteHost || lowerProto.byteLength > 0 || rest.byteIndexOf("@") > 0) {
      slashes = rest.startsWith("//");
      if (slashes && !(lowerProto.byteLength > 0 && __ntsc_url_hostless_protocol(lowerProto))) {
        rest = rest.byteSlice(2);
        this.slashes = true;
      } else {
        slashes = false;
      }
    }

    if (!__ntsc_url_hostless_protocol(lowerProto) &&
      (slashes || (lowerProto.byteLength > 0 && !__ntsc_url_slashed_protocol(lowerProto)))) {
      // Host ends at the first / ? #; an '@' before that ends the auth.
      let hostEnd = -1;
      let atSign = -1;
      let nonHost = -1;
      let at = 0;
      while (at < rest.byteLength) {
        const code = rest.byteAt(at);
        if (code === 9 || code === 10 || code === 13 || code === 32 || code === 34 || code === 37 || code === 39 ||
          code === 59 || code === 60 || code === 62 || code === 92 || code === 94 || code === 96 || code === 123 ||
          code === 124 || code === 125) {
          if (nonHost === -1) nonHost = at;
        } else if (code === 35 || code === 47 || code === 63) {
          if (nonHost === -1) nonHost = at;
          hostEnd = at;
          break;
        } else if (code === 64) {
          atSign = at;
          nonHost = -1;
        }
        at += 1;
      }
      let hostStart = 0;
      if (atSign !== -1) {
        this.auth = decodeURIComponent(rest.byteSlice(0, atSign));
        hostStart = atSign + 1;
      }
      let host = "";
      if (nonHost === -1) {
        host = rest.byteSlice(hostStart);
        rest = "";
      } else {
        host = rest.byteSlice(hostStart, nonHost);
        rest = rest.byteSlice(nonHost);
      }
      // Port.
      let portStart = host.byteLength;
      while (portStart > 0 && __ntsc_url_is_digit(host.byteAt(portStart - 1))) portStart -= 1;
      if (portStart > 0 && host.byteAt(portStart - 1) === 58) {
        const port = host.byteSlice(portStart);
        if (port.byteLength > 0) this.port = port;
        host = host.byteSlice(0, portStart - 1);
      }
      let hostname = host;
      const ipv6 = hostname.byteLength > 1 && hostname.byteAt(0) === 91 && hostname.byteAt(hostname.byteLength - 1) === 93;
      if (!ipv6) {
        // An invalid host character starts the path.
        let valid = 0;
        while (valid < hostname.byteLength) {
          const code = hostname.byteAt(valid);
          if (!__ntsc_url_is_host_char(code)) break;
          valid += 1;
        }
        if (valid < hostname.byteLength) {
          rest = "/" + hostname.byteSlice(valid) + rest;
          hostname = hostname.byteSlice(0, valid);
        }
      }
      hostname = hostname.byteLength > 255 ? "" : hostname.toLowerCase();
      this.hostname = hostname;
      this.host = hostname + (this.port !== null ? ":" + this.port : "");
      if (ipv6) {
        this.hostname = hostname.byteSlice(1, hostname.byteLength - 1);
        if (!rest.startsWith("/")) rest = "/" + rest;
      }
    }

    if (lowerProto !== "javascript:") rest = __ntsc_url_auto_escape(rest);

    const hashAt = rest.byteIndexOf("#");
    let beforeHash = rest;
    if (hashAt >= 0) {
      this.hash = rest.byteSlice(hashAt);
      beforeHash = rest.byteSlice(0, hashAt);
    }
    const questionAt = beforeHash.byteIndexOf("?");
    let pathPart = beforeHash;
    if (questionAt >= 0) {
      this.search = beforeHash.byteSlice(questionAt);
      const queryText = beforeHash.byteSlice(questionAt + 1);
      this.query = parseQueryString ? __ntsc_querystring_parse(queryText) : queryText;
      pathPart = beforeHash.byteSlice(0, questionAt);
    } else if (parseQueryString) {
      this.search = null;
      this.query = {};
    }
    if (pathPart.byteLength > 0) this.pathname = pathPart;
    else if (__ntsc_url_slashed_protocol(lowerProto) && this.hostname !== null && this.hostname.byteLength > 0) this.pathname = "/";
    if (this.pathname !== null || this.search !== null) {
      this.path = (this.pathname === null ? "" : this.pathname) + (this.search === null ? "" : this.search);
    }
    this.href = this.format();
    return this;
  }

  format(): string {
    let auth = "";
    if (this.auth !== null) {
      const encoded = encodeURIComponent(this.auth);
      // ':' stays readable in the auth.
      let out = "";
      let index = 0;
      while (index < encoded.byteLength) {
        if (encoded.byteSlice(index, index + 3) === "%3A") {
          out = out + ":";
          index += 3;
        } else {
          out = out + encoded.byteSlice(index, index + 1);
          index += 1;
        }
      }
      auth = out + "@";
    }
    let protocol = this.protocol === null ? "" : this.protocol;
    let pathname = this.pathname === null ? "" : this.pathname;
    let hash = this.hash === null ? "" : this.hash;
    let host = "";
    if (this.host !== null) {
      host = auth + this.host;
    } else if (this.hostname !== null) {
      const ipv6 = this.hostname.byteIndexOf(":") >= 0 && !(this.hostname.startsWith("[") && this.hostname.endsWith("]"));
      host = auth + (ipv6 ? "[" + this.hostname + "]" : this.hostname);
      if (this.port !== null) host = host + ":" + this.port;
    }
    let search = this.search === null ? "" : this.search;
    if (search.byteLength === 0 && this.query !== null && typeof this.query === "object") {
      const text = __ntsc_querystring_stringify(this.query);
      if (text.length > 0) search = "?" + text;
    }
    if (protocol.byteLength > 0 && !protocol.endsWith(":")) protocol = protocol + ":";
    let escapedPath = "";
    let index = 0;
    while (index < pathname.byteLength) {
      const code = pathname.byteAt(index);
      escapedPath = escapedPath + (code === 35 ? "%23" : code === 63 ? "%3F" : pathname.byteSlice(index, index + 1));
      index += 1;
    }
    pathname = escapedPath;
    if (this.slashes === true || (__ntsc_url_slashed_protocol(protocol) && host.byteLength > 0) ||
      (__ntsc_url_slashed_protocol(protocol) && this.host === null && this.hostname === null && protocol === "file:")) {
      if (this.slashes === true || host.byteLength > 0) {
        if (pathname.byteLength > 0 && !pathname.startsWith("/")) pathname = "/" + pathname;
        host = "//" + host;
      }
    }
    if (hash.byteLength > 0 && !hash.startsWith("#")) hash = "#" + hash;
    if (search.byteLength > 0 && !search.startsWith("?")) search = "?" + search;
    let escapedSearch = "";
    index = 0;
    while (index < search.byteLength) {
      escapedSearch = escapedSearch + (search.byteAt(index) === 35 ? "%23" : search.byteSlice(index, index + 1));
      index += 1;
    }
    return protocol + host + pathname + escapedSearch + hash;
  }

  resolve(relative: string): string {
    return __ntsc_url_resolve_legacy(this.format(), relative);
  }
}

function __ntsc_url_parse(url: string, parseQueryString?: boolean, slashesDenoteHost?: boolean): __ntsc_url_Url {
  if (typeof url !== "string") {
    throw __ntsc_url_type_error("ERR_INVALID_ARG_TYPE", 'The "url" argument must be of type string. Received ' + typeof url);
  }
  return new __ntsc_url_Url().parse(url, parseQueryString === true, slashesDenoteHost === true);
}

interface __NtscUrlFormatInput {
  protocol?: string | null;
  slashes?: boolean | null;
  auth?: string | null;
  host?: string | null;
  port?: string | number | null;
  hostname?: string | null;
  hash?: string | null;
  search?: string | null;
  query?: string | __NtscUrlQuery | null;
  pathname?: string | null;
}

function __ntsc_url_format(input: string | __ntsc_url_URL | __ntsc_url_Url | __NtscUrlFormatInput): string {
  if (typeof input === "string") return __ntsc_url_parse(input).format();
  if (input instanceof __ntsc_url_URL) return input.href;
  if (input instanceof __ntsc_url_Url) return input.format();
  const url = new __ntsc_url_Url();
  url.protocol = input.protocol === undefined ? null : input.protocol;
  url.slashes = input.slashes === undefined ? null : input.slashes;
  url.auth = input.auth === undefined ? null : input.auth;
  url.host = input.host === undefined ? null : input.host;
  url.port = input.port === undefined || input.port === null ? null : "" + input.port;
  url.hostname = input.hostname === undefined ? null : input.hostname;
  url.hash = input.hash === undefined ? null : input.hash;
  url.search = input.search === undefined ? null : input.search;
  url.query = input.query === undefined ? null : input.query;
  url.pathname = input.pathname === undefined ? null : input.pathname;
  return url.format();
}

/** url.resolve: a base and a relative reference, with the WHATWG resolution for absolute bases. */
function __ntsc_url_resolve_legacy(from: string, to: string): string {
  const base = __ntsc_url_parse(from, false, true);
  const target = __ntsc_url_parse(to, false, true);
  if (target.protocol !== null && target.protocol !== base.protocol) return target.format();
  if (target.host !== null && target.slashes === true) {
    target.protocol = base.protocol;
    return target.format();
  }
  const result = new __ntsc_url_Url();
  result.protocol = base.protocol;
  result.slashes = base.slashes;
  result.auth = base.auth;
  result.host = base.host;
  result.hostname = base.hostname;
  result.port = base.port;
  const targetPath = target.pathname === null ? "" : target.pathname;
  if (targetPath.byteLength === 0) {
    result.pathname = base.pathname;
    result.search = target.search !== null ? target.search : base.search;
  } else {
    let combined = targetPath;
    if (!targetPath.startsWith("/")) {
      const basePath = base.pathname === null ? "/" : base.pathname;
      combined = basePath.byteSlice(0, basePath.byteLastIndexOf("/") + 1) + targetPath;
    }
    const segments: string[] = [];
    __ntsc_url_push_path(segments, combined.byteSlice(1), false);
    result.pathname = __ntsc_url_join_path(segments);
    result.search = target.search;
  }
  result.hash = target.hash;
  return result.format();
}

// --- http options ------------------------------------------------------------------

interface __NtscUrlHttpOptions {
  protocol: string;
  hostname: string;
  hash: string;
  search: string;
  pathname: string;
  path: string;
  href: string;
  port?: number;
  auth?: string;
}

// The keys every URL has (its own fields): the others are ones a program added.
let __ntsc_url_own_keys: string[] | null = null;

function __ntsc_url_is_own_key(key: string): boolean {
  if (__ntsc_url_own_keys === null) __ntsc_url_own_keys = __ntsc_json_object_keys_api(new __ntsc_url_URL("http://a"));
  const keys = __ntsc_url_own_keys;
  let index = 0;
  while (index < keys.length) {
    if (keys[index] === key) return true;
    index += 1;
  }
  return false;
}

function __ntsc_url_urlToHttpOptions(url: __ntsc_url_URL): __NtscUrlHttpOptions {
  const hostname = url.hostname.startsWith("[") ? url.hostname.byteSlice(1, url.hostname.byteLength - 1) : url.hostname;
  // Node's `{ ...url, protocol, ... }`: a property the program added to the URL
  // (`url.headers = {...}`) is an option too.
  const added: string[] = [];
  const keys = __ntsc_json_object_keys_api(url);
  let at = 0;
  while (at < keys.length) {
    if (!__ntsc_url_is_own_key(keys[at]!)) __ntsc_array_push_native(added, keys[at]!);
    at += 1;
  }
  const options: __NtscUrlHttpOptions = {
    protocol: url.protocol,
    hostname: hostname,
    hash: url.hash,
    search: url.search,
    pathname: url.pathname,
    path: url.pathname + url.search,
    href: url.href,
  };
  if (url.port.byteLength > 0) options.port = Number(url.port);
  if (url.username.byteLength > 0 || url.password.byteLength > 0) {
    options.auth = decodeURIComponent(url.username) + ":" + decodeURIComponent(url.password);
  }
  at = 0;
  while (at < added.length) {
    const key = added[at]!;
    if (__ntsc_json_plain_get_property_api(options, key) === undefined) __ntsc_json_plain_set_property_api(options, key, __ntsc_json_plain_get_property_api(url, key));
    at += 1;
  }
  return options;
}

function __ntsc_url_fileURLToPath(url: string | __ntsc_url_URL): string {
  const parsed = typeof url === "string" ? new __ntsc_url_URL(url) : url;
  if (parsed.protocol !== "file:") throw __ntsc_url_type_error("ERR_INVALID_URL_SCHEME", "The URL must be of scheme file");
  return __ntsc_url_percent_decode(parsed.pathname);
}

function __ntsc_url_pathToFileURL(path: string): __ntsc_url_URL {
  return new __ntsc_url_URL("file://" + __ntsc_url_encode_set(path, __NTSC_URL_SET_PATH));
}

const __ntsc_url = {
  URL: __ntsc_url_URL,
  URLSearchParams: __ntsc_url_URLSearchParams,
  Url: __ntsc_url_Url,
  parse: __ntsc_url_parse,
  format: __ntsc_url_format,
  resolve: __ntsc_url_resolve_legacy,
  urlToHttpOptions: __ntsc_url_urlToHttpOptions,
  fileURLToPath: __ntsc_url_fileURLToPath,
  pathToFileURL: __ntsc_url_pathToFileURL,
};

export {
  __ntsc_url_URL as URL,
  __ntsc_url_URLSearchParams as URLSearchParams,
  __ntsc_url_Url as Url,
  __ntsc_url_fileURLToPath as fileURLToPath,
  __ntsc_url_format as format,
  __ntsc_url_parse as parse,
  __ntsc_url_pathToFileURL as pathToFileURL,
  __ntsc_url_resolve_legacy as resolve,
  __ntsc_url_urlToHttpOptions as urlToHttpOptions,
  // Raw names for the other runtimes (native:http).
  __ntsc_url_URL,
  __ntsc_url_urlToHttpOptions,
};
export default __ntsc_url;
