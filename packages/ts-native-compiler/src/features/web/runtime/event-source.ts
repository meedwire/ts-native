/** EventSource of the HTML standard (server-sent events) over the exchange of fetch.ts. */
import "native:string";
import { __ntsc_string_well_formed_utf8 } from "native:string";
import { __ntsc_json_plain_get_property_api } from "native:ts";
import { clearTimeout as __ntsc_web_event_clear, setTimeout as __ntsc_web_event_after } from "native:timers";
import type { NativeTimeout } from "native:timers";
import { __ntsc_url_URL } from "native:url";
import { __ntsc_events_DOMException } from "../../events/runtime/dom-exception.ts";
import { __ntsc_events_Event, __ntsc_events_EventTarget } from "../../events/runtime/event-target.ts";
import { __ntsc_web_Exchange } from "./fetch.ts";
import { __ntsc_web_MessageEvent } from "./message-event.ts";
import { __ntsc_web_Request } from "./request.ts";
import type { __ntsc_web_Response } from "./response.ts";
import { __NTSC_WEB_OPEN } from "./source.ts";
import type { __ntsc_web_Source } from "./source.ts";

/** Time before it connects again, until the server says another. */
const __NTSC_WEB_RETRY = 3000;

export class __ntsc_web_EventSource extends __ntsc_events_EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;

  __ntsc_url: string;
  __ntsc_credentials: boolean;
  __ntsc_state: number;
  __ntsc_exchange: __ntsc_web_Exchange | null;
  __ntsc_timer: NativeTimeout | null;
  __ntsc_retry: number;
  __ntsc_origin: string;
  /** The id the next request tells, and the one of the event being read. */
  __ntsc_last_id: string;
  __ntsc_id: string;
  __ntsc_name: string;
  __ntsc_data: string;
  __ntsc_has_data: boolean;
  /** A line that did not end yet. */
  __ntsc_line: string;
  __ntsc_first: boolean;
  /** The line before ended in CR: an LF now is still its end. */
  __ntsc_after_cr: boolean;

  constructor(url: unknown, options?: unknown) {
    super();
    let address = "";
    try {
      address = new __ntsc_url_URL("" + url).href;
    } catch {
      throw new __ntsc_events_DOMException("Invalid URL: " + url, "SyntaxError");
    }
    this.__ntsc_url = address;
    this.__ntsc_credentials = options !== undefined && options !== null &&
      __ntsc_json_plain_get_property_api<unknown>(options, "withCredentials") === true;
    this.__ntsc_state = 0;
    this.__ntsc_exchange = null;
    this.__ntsc_timer = null;
    this.__ntsc_retry = __NTSC_WEB_RETRY;
    this.__ntsc_origin = "";
    this.__ntsc_last_id = "";
    this.__ntsc_id = "";
    this.__ntsc_name = "";
    this.__ntsc_data = "";
    this.__ntsc_has_data = false;
    this.__ntsc_line = "";
    this.__ntsc_first = true;
    this.__ntsc_after_cr = false;
    this.__ntsc_connect();
  }

  get CONNECTING(): number { return 0; }
  get OPEN(): number { return 1; }
  get CLOSED(): number { return 2; }
  get url(): string { return this.__ntsc_url; }
  get withCredentials(): boolean { return this.__ntsc_credentials; }
  get readyState(): number { return this.__ntsc_state; }

  get onopen(): unknown { return this.__ntsc_get_handler("open"); }
  set onopen(value: unknown) { this.__ntsc_set_handler("open", value); }
  get onmessage(): unknown { return this.__ntsc_get_handler("message"); }
  set onmessage(value: unknown) { this.__ntsc_set_handler("message", value); }
  get onerror(): unknown { return this.__ntsc_get_handler("error"); }
  set onerror(value: unknown) { this.__ntsc_set_handler("error", value); }

  close(): void {
    this.__ntsc_state = 2;
    if (this.__ntsc_timer !== null) __ntsc_web_event_clear(this.__ntsc_timer);
    this.__ntsc_timer = null;
    const exchange = this.__ntsc_exchange;
    this.__ntsc_exchange = null;
    if (exchange !== null && !exchange.ended) exchange.finish();
  }

  __ntsc_tell(event: __ntsc_events_Event): void {
    event.__ntsc_trusted = true;
    this.dispatchEvent(event);
  }

  __ntsc_connect(): void {
    const headers: string[][] = [["accept", "text/event-stream"], ["cache-control", "no-cache"]];
    if (this.__ntsc_last_id.byteLength > 0) headers[2] = ["last-event-id", this.__ntsc_last_id];
    const exchange = new __ntsc_web_Exchange(new __ntsc_web_Request(this.__ntsc_url, { headers, credentials: this.__ntsc_credentials ? "include" : "same-origin" }),
      (response): void => { this.__ntsc_answer(response); }, (): void => { this.__ntsc_again(); });
    this.__ntsc_exchange = exchange;
    exchange.start();
  }

  /** The connection is over: another one in a while. */
  __ntsc_again(): void {
    if (this.__ntsc_state === 2) return;
    this.__ntsc_exchange = null;
    this.__ntsc_state = 0;
    this.__ntsc_timer = __ntsc_web_event_after((): void => {
      this.__ntsc_timer = null;
      this.__ntsc_connect();
    }, this.__ntsc_retry);
    this.__ntsc_tell(new __ntsc_events_Event("error"));
  }

  __ntsc_answer(response: __ntsc_web_Response): void {
    if (this.__ntsc_state === 2) return;
    const type = response.__ntsc_headers.get("content-type");
    const source = response.__ntsc_source;
    if (response.__ntsc_status !== 200 || type === null || type.split(";")[0]!.trim().toLowerCase() !== "text/event-stream" || source === null) {
      this.close();
      this.__ntsc_tell(new __ntsc_events_Event("error"));
      return;
    }
    this.__ntsc_origin = new __ntsc_url_URL(response.__ntsc_url).origin;
    this.__ntsc_line = "";
    this.__ntsc_first = true;
    this.__ntsc_after_cr = false;
    this.__ntsc_forget();
    this.__ntsc_state = 1;
    this.__ntsc_tell(new __ntsc_events_Event("open"));
    this.__ntsc_read(source);
  }

  __ntsc_read(source: __ntsc_web_Source): void {
    while (this.__ntsc_state === 1) {
      if (source.buffered > 0) this.__ntsc_take(source.takeArrived());
      else if (source.state !== __NTSC_WEB_OPEN) this.__ntsc_again();
      else {
        source.wait((): void => { this.__ntsc_read(source); });
        return;
      }
    }
  }

  /** The start of an event. */
  __ntsc_forget(): void {
    this.__ntsc_name = "";
    this.__ntsc_data = "";
    this.__ntsc_has_data = false;
    this.__ntsc_id = this.__ntsc_last_id;
  }

  __ntsc_take(bytes: string): void {
    let at = 0;
    let feed = bytes.byteIndexOf("\n");
    let turn = bytes.byteIndexOf("\r");
    while (this.__ntsc_state === 1 && at < bytes.byteLength) {
      if (this.__ntsc_after_cr) {
        this.__ntsc_after_cr = false;
        if (feed === at) {
          at += 1;
          feed = bytes.byteIndexOf("\n", at);
          continue;
        }
      }
      const end = feed < 0 ? turn : turn < 0 ? feed : Math.min(feed, turn);
      if (end < 0) {
        this.__ntsc_line = this.__ntsc_line + bytes.byteSlice(at);
        return;
      }
      let line = this.__ntsc_line + bytes.byteSlice(at, end);
      this.__ntsc_line = "";
      at = end + 1;
      if (end === turn) {
        this.__ntsc_after_cr = true;
        turn = bytes.byteIndexOf("\r", at);
      } else {
        feed = bytes.byteIndexOf("\n", at);
      }
      line = __ntsc_string_well_formed_utf8(line);
      // The byte order mark, three bytes.
      if (this.__ntsc_first && line.startsWith("\uFEFF")) line = line.byteSlice(3);
      this.__ntsc_first = false;
      if (line.byteLength === 0) this.__ntsc_event();
      else this.__ntsc_field(line);
    }
  }

  __ntsc_field(line: string): void {
    const colon = line.byteIndexOf(":");
    if (colon === 0) return;
    const name = colon < 0 ? line : line.byteSlice(0, colon);
    let value = colon < 0 ? "" : line.byteSlice(colon + 1);
    if (value.startsWith(" ")) value = value.byteSlice(1);
    if (name === "data") {
      this.__ntsc_data = this.__ntsc_has_data ? this.__ntsc_data + "\n" + value : value;
      this.__ntsc_has_data = true;
    } else if (name === "event") this.__ntsc_name = value;
    else if (name === "id") {
      if (value.byteIndexOf("\0") < 0) this.__ntsc_id = value;
    } else if (name === "retry") {
      let index = 0;
      while (index < value.byteLength && value.byteAt(index) >= 48 && value.byteAt(index) <= 57) index += 1;
      if (index > 0 && index === value.byteLength) this.__ntsc_retry = Number(value);
    }
  }

  __ntsc_event(): void {
    this.__ntsc_last_id = this.__ntsc_id;
    const event = this.__ntsc_has_data && this.__ntsc_data.byteLength > 0
      ? new __ntsc_web_MessageEvent(this.__ntsc_name.byteLength > 0 ? this.__ntsc_name : "message",
        { data: this.__ntsc_data, origin: this.__ntsc_origin, lastEventId: this.__ntsc_last_id })
      : null;
    this.__ntsc_forget();
    if (event !== null) this.__ntsc_tell(event);
  }
}
