/** Response.json() and Request.json(): native:json both ways, only when a program names `json`. */
import { __ntsc_json_parse_api, __ntsc_json_stringify_api } from "native:json";

export function __ntsc_web_json_parse(text: string): unknown {
  return __ntsc_json_parse_api(text);
}

export function __ntsc_web_json_stringify(value: unknown): string {
  return __ntsc_json_stringify_api(value);
}
