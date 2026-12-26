/** Response of the Fetch standard. */
import "native:string";
import { __ntsc_json_plain_get_property_api } from "native:ts";
import { __ntsc_url_URL } from "native:url";
import { __ntsc_web_type_error } from "./errors.ts";
import { __ntsc_web_Body, __ntsc_web_extract, __ntsc_web_hook_json_stringify } from "./body.ts";

function __ntsc_web_field(init: unknown, name: string): unknown {
  return init === undefined || init === null ? undefined : __ntsc_json_plain_get_property_api<unknown>(init, name);
}

/** RFC 9112's reason-phrase. */
function __ntsc_web_is_reason(text: string): boolean {
  let index = 0;
  while (index < text.byteLength) {
    const code = text.byteAt(index);
    if ((code < 32 && code !== 9) || code === 127) return false;
    index += 1;
  }
  return true;
}

export class __ntsc_web_Response extends __ntsc_web_Body {
  __ntsc_status: number;
  __ntsc_status_text: string;
  __ntsc_type: string;
  __ntsc_url: string;
  __ntsc_redirected: boolean;

  constructor(body?: unknown, init?: unknown) {
    super();
    this.__ntsc_type = "default";
    this.__ntsc_url = "";
    this.__ntsc_redirected = false;
    const status = __ntsc_web_field(init, "status");
    const code = status === undefined ? 200 : Number(status);
    if (!(code >= 200 && code <= 599)) throw new RangeError("init[\"status\"] must be in the range of 200 to 599, inclusive.");
    this.__ntsc_status = Math.floor(code);
    const text = __ntsc_web_field(init, "statusText");
    this.__ntsc_status_text = text === undefined ? "" : "" + text;
    if (!__ntsc_web_is_reason(this.__ntsc_status_text)) throw new TypeError("Invalid statusText");
    const headers = __ntsc_web_field(init, "headers");
    if (headers !== undefined) this.__ntsc_headers.__ntsc_fill(headers);
    if (body === undefined || body === null) return;
    if (code === 204 || code === 205 || code === 304) throw new TypeError("Response constructor: Invalid response status code " + code);
    const extracted = __ntsc_web_extract(body);
    this.__ntsc_source = extracted.source;
    if (extracted.type.byteLength > 0 && !this.__ntsc_headers.has("content-type")) this.__ntsc_headers.append("content-type", extracted.type);
  }

  get type(): string { return this.__ntsc_type; }
  get url(): string { return this.__ntsc_url; }
  get redirected(): boolean { return this.__ntsc_redirected; }
  get status(): number { return this.__ntsc_status; }
  get ok(): boolean { return this.__ntsc_status >= 200 && this.__ntsc_status <= 299; }
  get statusText(): string { return this.__ntsc_status_text; }

  clone(): __ntsc_web_Response {
    if (this.__ntsc_unusable()) throw new TypeError("Response.clone: Body has already been consumed.");
    const copy = new __ntsc_web_Response();
    copy.__ntsc_source = this.__ntsc_split();
    copy.__ntsc_headers.__ntsc_fill(this.__ntsc_headers);
    copy.__ntsc_headers.__ntsc_guard = this.__ntsc_headers.__ntsc_guard;
    copy.__ntsc_status = this.__ntsc_status;
    copy.__ntsc_status_text = this.__ntsc_status_text;
    copy.__ntsc_type = this.__ntsc_type;
    copy.__ntsc_url = this.__ntsc_url;
    copy.__ntsc_redirected = this.__ntsc_redirected;
    return copy;
  }

  static error(): __ntsc_web_Response {
    const response = new __ntsc_web_Response();
    response.__ntsc_status = 0;
    response.__ntsc_type = "error";
    response.__ntsc_headers.__ntsc_guard = 2;
    return response;
  }

  static json(data: unknown, init?: unknown): __ntsc_web_Response {
    const response = new __ntsc_web_Response(__ntsc_web_hook_json_stringify(data), init);
    const headers = __ntsc_web_field(init, "headers");
    // The string's own type gives way to JSON's; one the program gave stays.
    if (headers === undefined || response.__ntsc_headers.__ntsc_get("content-type") === "text/plain;charset=UTF-8") {
      response.__ntsc_headers.set("content-type", "application/json");
    }
    return response;
  }

  static redirect(url: unknown, status?: number): __ntsc_web_Response {
    let address = "";
    try {
      address = new __ntsc_url_URL("" + url).href;
    } catch (error) {
      throw __ntsc_web_type_error("Failed to parse URL from " + url, error);
    }
    const code = status ?? 302;
    if (code !== 301 && code !== 302 && code !== 303 && code !== 307 && code !== 308) throw new RangeError("Invalid status code " + code);
    const response = new __ntsc_web_Response(null, { status: code, headers: [["location", address]] });
    response.__ntsc_headers.__ntsc_guard = 2;
    return response;
  }
}
