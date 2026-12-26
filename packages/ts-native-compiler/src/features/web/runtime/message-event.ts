/** MessageEvent and CloseEvent: what a WebSocket and an EventSource tell. */
import { __ntsc_json_plain_get_property_api } from "native:ts";
import { __ntsc_events_Event } from "../../events/runtime/event-target.ts";

function __ntsc_web_event_option(options: unknown, name: string, otherwise: unknown): unknown {
  if (options === undefined || options === null) return otherwise;
  const value = __ntsc_json_plain_get_property_api<unknown>(options, name);
  return value === undefined ? otherwise : value;
}

export class __ntsc_web_MessageEvent extends __ntsc_events_Event {
  __ntsc_data: unknown;
  __ntsc_origin: string;
  __ntsc_last_id: string;

  constructor(type: string, options?: unknown) {
    super(type, options);
    this.__ntsc_data = __ntsc_web_event_option(options, "data", null);
    this.__ntsc_origin = "" + __ntsc_web_event_option(options, "origin", "");
    this.__ntsc_last_id = "" + __ntsc_web_event_option(options, "lastEventId", "");
  }

  get data(): unknown { return this.__ntsc_data; }
  get origin(): string { return this.__ntsc_origin; }
  get lastEventId(): string { return this.__ntsc_last_id; }
}

export class __ntsc_web_CloseEvent extends __ntsc_events_Event {
  __ntsc_clean: boolean;
  __ntsc_code: number;
  __ntsc_text: string;

  constructor(type: string, options?: unknown) {
    super(type, options);
    this.__ntsc_clean = __ntsc_web_event_option(options, "wasClean", false) === true;
    this.__ntsc_code = Number(__ntsc_web_event_option(options, "code", 0)) & 65535;
    this.__ntsc_text = "" + __ntsc_web_event_option(options, "reason", "");
  }

  get wasClean(): boolean { return this.__ntsc_clean; }
  get code(): number { return this.__ntsc_code; }
  get reason(): string { return this.__ntsc_text; }
}
