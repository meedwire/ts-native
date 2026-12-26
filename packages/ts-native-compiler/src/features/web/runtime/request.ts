/** Request of the Fetch standard; fetch() itself makes one from its arguments. */
import "native:string";
import { __ntsc_json_plain_get_property_api } from "native:ts";
import { __ntsc_url_URL } from "native:url";
import { __ntsc_web_Body, __ntsc_web_extract } from "./body.ts";
import { __ntsc_web_type_error } from "./errors.ts";
import { __NTSC_WEB_GUARD_REQUEST } from "./headers.ts";
import { __ntsc_web_is_token } from "./token.ts";

// Weak hooks of the EventTarget runtime (features/events/index.ts): without it no AbortSignal exists.
export function __ntsc_web_hook_signal_state(_signal: unknown): number { return -1; }
export function __ntsc_web_hook_signal_reason(_signal: unknown): unknown { return undefined; }
export function __ntsc_web_hook_on_abort(_signal: unknown, _listener: () => void): () => void { return (): void => {}; }
function __ntsc_web_hook_new_signal(): unknown { return null; }

/** The standard's normalized method; the ones that would change what a connection is are refused. */
function __ntsc_web_method_of(value: unknown): string {
  const method = "" + value;
  if (!__ntsc_web_is_token(method)) throw new TypeError("'" + method + "' is not a valid HTTP method.");
  const upper = method.toUpperCase();
  if (upper === "CONNECT" || upper === "TRACE" || upper === "TRACK") throw new TypeError("'" + method + "' HTTP method is unsupported.");
  if (upper === "DELETE" || upper === "GET" || upper === "HEAD" || upper === "OPTIONS" || upper === "POST" || upper === "PUT") return upper;
  return method;
}

export class __ntsc_web_Request extends __ntsc_web_Body {
  __ntsc_method: string;
  __ntsc_url: string;
  __ntsc_redirect: string;
  __ntsc_credentials: string;
  __ntsc_signal: unknown;

  constructor(input: unknown, init?: unknown) {
    super();
    this.__ntsc_method = "GET";
    this.__ntsc_url = "";
    this.__ntsc_redirect = "follow";
    this.__ntsc_credentials = "same-origin";
    this.__ntsc_signal = null;
    let from: __ntsc_web_Request | null = null;
    if (input instanceof __ntsc_web_Request) {
      from = input;
      this.__ntsc_url = input.__ntsc_url;
      this.__ntsc_method = input.__ntsc_method;
      this.__ntsc_redirect = input.__ntsc_redirect;
      this.__ntsc_credentials = input.__ntsc_credentials;
      this.__ntsc_signal = input.__ntsc_signal;
    } else {
      const text = input instanceof __ntsc_url_URL ? input.href : "" + input;
      let url: __ntsc_url_URL;
      try {
        url = new __ntsc_url_URL(text);
      } catch (error) {
        throw __ntsc_web_type_error("Failed to parse URL from " + text, error);
      }
      if (url.username.length > 0 || url.password.length > 0) {
        throw new TypeError("Request cannot be constructed from a URL that includes credentials: " + text);
      }
      this.__ntsc_url = url.href;
    }
    const field = (name: string): unknown =>
      init === undefined || init === null ? undefined : __ntsc_json_plain_get_property_api<unknown>(init, name);

    const redirect = field("redirect");
    if (redirect !== undefined) {
      if (redirect !== "follow" && redirect !== "error" && redirect !== "manual") {
        throw new TypeError("Request constructor: " + redirect + " is not an accepted type. Expected one of follow, error, manual.");
      }
      this.__ntsc_redirect = "" + redirect;
    }
    const credentials = field("credentials");
    if (credentials !== undefined) {
      if (credentials !== "omit" && credentials !== "same-origin" && credentials !== "include") {
        throw new TypeError("Request constructor: " + credentials + " is not an accepted type. Expected one of omit, same-origin, include.");
      }
      this.__ntsc_credentials = "" + credentials;
    }
    const method = field("method");
    if (method !== undefined) this.__ntsc_method = __ntsc_web_method_of(method);
    const signal = field("signal");
    if (signal === null) this.__ntsc_signal = null;
    else if (signal !== undefined) {
      if (__ntsc_web_hook_signal_state(signal) < 0) {
        throw new TypeError("Failed to construct 'Request': member signal is not of type AbortSignal.");
      }
      this.__ntsc_signal = signal;
    }

    this.__ntsc_headers.__ntsc_guard = __NTSC_WEB_GUARD_REQUEST;
    const headers = field("headers");
    if (headers !== undefined) this.__ntsc_headers.__ntsc_fill(headers);
    else if (from !== null) this.__ntsc_headers.__ntsc_fill(from.__ntsc_headers);

    const body = field("body");
    const given = body !== undefined && body !== null;
    if ((given || (from !== null && from.__ntsc_source !== null)) && (this.__ntsc_method === "GET" || this.__ntsc_method === "HEAD")) {
      throw new TypeError("Request with GET/HEAD method cannot have body.");
    }
    if (given) {
      const extracted = __ntsc_web_extract(body);
      if (extracted.source.stream !== null && field("duplex") === undefined) {
        throw new TypeError("RequestInit: duplex option is required when sending a body.");
      }
      this.__ntsc_source = extracted.source;
      if (extracted.type.byteLength > 0 && !this.__ntsc_headers.has("content-type")) this.__ntsc_headers.append("content-type", extracted.type);
      return;
    }
    if (from === null || from.__ntsc_source === null) return;
    if (from.__ntsc_unusable()) throw new TypeError("Cannot construct a Request with a Request object that has already been used.");
    // The body moves to the new request.
    this.__ntsc_source = from.__ntsc_split();
    from.__ntsc_source!.taken = true;
  }

  get method(): string { return this.__ntsc_method; }
  get url(): string { return this.__ntsc_url; }
  get redirect(): string { return this.__ntsc_redirect; }
  get credentials(): string { return this.__ntsc_credentials; }
  get signal(): unknown {
    if (this.__ntsc_signal === null) this.__ntsc_signal = __ntsc_web_hook_new_signal();
    return this.__ntsc_signal;
  }

  clone(): __ntsc_web_Request {
    if (this.__ntsc_unusable()) throw new TypeError("unusable");
    const copy = new __ntsc_web_Request(this.__ntsc_url);
    copy.__ntsc_method = this.__ntsc_method;
    copy.__ntsc_redirect = this.__ntsc_redirect;
    copy.__ntsc_credentials = this.__ntsc_credentials;
    copy.__ntsc_signal = this.__ntsc_signal;
    copy.__ntsc_headers.__ntsc_fill(this.__ntsc_headers);
    copy.__ntsc_source = this.__ntsc_split();
    return copy;
  }
}
