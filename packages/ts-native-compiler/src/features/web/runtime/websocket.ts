/** WebSocket of the WebSockets standard: the object of the program; the protocol is socket-link.*.ts. */
import "native:string";
import {
  __ntsc_array_push_native, __ntsc_json_plain_get_property_api, __ntsc_string_byte_length_native, __ntsc_string_data_address_native,
} from "native:ts";
import { __ntsc_string_well_formed_utf8 } from "native:string";
import { __ntsc_url_URL } from "native:url";
import { mem } from "native:mem";
import { __ntsc_events_DOMException } from "../../events/runtime/dom-exception.ts";
import { __ntsc_events_Event, __ntsc_events_EventTarget } from "../../events/runtime/event-target.ts";
import { __ntsc_web_Blob, __ntsc_web_blob_make } from "./blob.ts";
import { __ntsc_web_socket_headers } from "./socket-headers.ts";
import { __ntsc_web_CloseEvent, __ntsc_web_MessageEvent } from "./message-event.ts";
import { __ntsc_web_address, __ntsc_web_view_bytes } from "./source.ts";
import {
  __NTSC_WEB_LINK_BINARY, __NTSC_WEB_LINK_CLOSED, __NTSC_WEB_LINK_CLOSING, __NTSC_WEB_LINK_OPEN, __NTSC_WEB_LINK_WRITTEN,
} from "./socket-events.ts";
import { __ntsc_web_Link } from "./socket-link.ts";
import { __ntsc_web_is_token } from "./token.ts";

export class __ntsc_web_WebSocket extends __ntsc_events_EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  __ntsc_url: string;
  __ntsc_origin: string;
  __ntsc_state: number;
  __ntsc_buffered: number;
  __ntsc_protocol: string;
  __ntsc_binary: string;
  __ntsc_link: __ntsc_web_Link;

  /** OPTIONS: the subprotocols, or `{ protocols, headers }`, as in Node and Bun. */
  constructor(url: unknown, options?: unknown) {
    super();
    let protocols = options;
    let headers: string[] = [];
    if (typeof options === "object" && options !== null && !Array.isArray(options)) {
      protocols = __ntsc_json_plain_get_property_api<unknown>(options, "protocols");
      headers = __ntsc_web_socket_headers(__ntsc_json_plain_get_property_api<unknown>(options, "headers"));
    }
    let address: __ntsc_url_URL;
    try {
      address = new __ntsc_url_URL("" + url);
    } catch {
      throw new __ntsc_events_DOMException("Invalid URL: " + url, "SyntaxError");
    }
    if (address.protocol === "http:") address = new __ntsc_url_URL("ws:" + address.href.slice(5));
    else if (address.protocol === "https:") address = new __ntsc_url_URL("wss:" + address.href.slice(6));
    if (address.protocol !== "ws:" && address.protocol !== "wss:") {
      throw new __ntsc_events_DOMException("The URL's scheme must be ws, wss, http or https, not " + address.protocol, "SyntaxError");
    }
    if (address.href.indexOf("#") >= 0) throw new __ntsc_events_DOMException("The URL has a fragment", "SyntaxError");
    const wanted: string[] = [];
    if (Array.isArray(protocols)) {
      let index = 0;
      while (index < protocols.length) {
        __ntsc_array_push_native(wanted, "" + protocols[index]);
        index += 1;
      }
    } else if (protocols !== undefined) {
      __ntsc_array_push_native(wanted, "" + protocols);
    }
    let index = 0;
    while (index < wanted.length) {
      if (!__ntsc_web_is_token(wanted[index]!)) throw new __ntsc_events_DOMException("Invalid subprotocol: " + wanted[index]!, "SyntaxError");
      let other = 0;
      while (other < index) {
        if (wanted[other]!.toLowerCase() === wanted[index]!.toLowerCase()) throw new __ntsc_events_DOMException("Repeated subprotocol: " + wanted[index]!, "SyntaxError");
        other += 1;
      }
      index += 1;
    }
    this.__ntsc_url = address.href;
    this.__ntsc_origin = address.protocol + "//" + address.host;
    this.__ntsc_state = 0;
    this.__ntsc_buffered = 0;
    this.__ntsc_protocol = "";
    this.__ntsc_binary = "blob";
    this.__ntsc_link = new __ntsc_web_Link(address, wanted, headers, (): void => { this.__ntsc_pump(); });
  }

  get CONNECTING(): number { return 0; }
  get OPEN(): number { return 1; }
  get CLOSING(): number { return 2; }
  get CLOSED(): number { return 3; }
  get url(): string { return this.__ntsc_url; }
  get readyState(): number { return this.__ntsc_state; }
  get bufferedAmount(): number { return this.__ntsc_buffered; }
  get protocol(): string { return this.__ntsc_protocol; }
  /** None is ever asked for. */
  get extensions(): string { return ""; }
  get binaryType(): string { return this.__ntsc_binary; }
  set binaryType(value: string) {
    if (value === "blob" || value === "arraybuffer") this.__ntsc_binary = value;
  }

  get onopen(): unknown { return this.__ntsc_get_handler("open"); }
  set onopen(value: unknown) { this.__ntsc_set_handler("open", value); }
  get onmessage(): unknown { return this.__ntsc_get_handler("message"); }
  set onmessage(value: unknown) { this.__ntsc_set_handler("message", value); }
  get onerror(): unknown { return this.__ntsc_get_handler("error"); }
  set onerror(value: unknown) { this.__ntsc_set_handler("error", value); }
  get onclose(): unknown { return this.__ntsc_get_handler("close"); }
  set onclose(value: unknown) { this.__ntsc_set_handler("close", value); }

  send(data: unknown): void {
    if (this.__ntsc_state === 0) throw new __ntsc_events_DOMException("Still in CONNECTING state", "InvalidStateError");
    let bytes = "";
    let binary = true;
    if (data instanceof __ntsc_web_Blob) bytes = data.__ntsc_bytes;
    else if (data instanceof ArrayBuffer) bytes = __ntsc_web_view_bytes(data);
    else if (ArrayBuffer.isView(data)) bytes = __ntsc_web_view_bytes(data);
    else {
      bytes = __ntsc_string_well_formed_utf8("" + data);
      binary = false;
    }
    // Counted even when it will not go: the standard's way to say that the connection is closing.
    this.__ntsc_buffered += __ntsc_string_byte_length_native(bytes);
    if (this.__ntsc_state === 1) this.__ntsc_link.send(binary, bytes);
  }

  close(code?: number, reason?: string): void {
    let status = 1005;
    if (code !== undefined) {
      status = Math.min(Math.max(Math.trunc(Number(code)), 0), 65535);
      if (status !== 1000 && !(status >= 3000 && status <= 4999)) {
        throw new __ntsc_events_DOMException("The close code must be 1000 or from 3000 to 4999, not " + code, "InvalidAccessError");
      }
    }
    const text = reason === undefined ? "" : __ntsc_string_well_formed_utf8("" + reason);
    if (__ntsc_string_byte_length_native(text) > 123) throw new __ntsc_events_DOMException("The close reason has more than 123 bytes", "SyntaxError");
    if (this.__ntsc_state >= 2) return;
    const open = this.__ntsc_state === 1;
    this.__ntsc_state = 2;
    if (open) this.__ntsc_link.close(status === 1005 && text.length > 0 ? 1000 : status, text);
    else this.__ntsc_link.fail();
  }

  __ntsc_tell(event: __ntsc_events_Event): void {
    event.__ntsc_trusted = true;
    this.dispatchEvent(event);
  }

  /** One event for each turn: what its listeners left to do (promises) comes before the next one. */
  __ntsc_pump(): void {
    const link = this.__ntsc_link;
    while (true) {
      const found = link.next();
      if (found === 0) return;
      if (found === __NTSC_WEB_LINK_WRITTEN) {
        this.__ntsc_buffered -= link.code;
        continue;
      }
      if (found === __NTSC_WEB_LINK_CLOSING) {
        this.__ntsc_state = 2;
        continue;
      }
      if (found === __NTSC_WEB_LINK_CLOSED) {
        this.__ntsc_state = 3;
        if (link.failed) this.__ntsc_tell(new __ntsc_events_Event("error"));
        this.__ntsc_tell(new __ntsc_web_CloseEvent("close", { wasClean: link.clean, code: link.code, reason: link.text }));
        return;
      }
      if (found === __NTSC_WEB_LINK_OPEN) {
        if (this.__ntsc_state !== 0) continue;
        this.__ntsc_state = 1;
        this.__ntsc_protocol = link.text;
        link.again();
        this.__ntsc_tell(new __ntsc_events_Event("open"));
        return;
      }
      if (this.__ntsc_state !== 1) continue;
      let data: unknown = link.text;
      if (found === __NTSC_WEB_LINK_BINARY) {
        if (this.__ntsc_binary === "blob") {
          data = __ntsc_web_blob_make(link.text, "");
        } else {
          const length = __ntsc_string_byte_length_native(link.text);
          const buffer = new ArrayBuffer(length);
          if (length > 0) mem.copy(__ntsc_web_address(buffer), __ntsc_string_data_address_native(link.text), length);
          data = buffer;
        }
      }
      link.text = "";
      link.again();
      this.__ntsc_tell(new __ntsc_web_MessageEvent("message", { data, origin: this.__ntsc_origin }));
      return;
    }
  }
}
