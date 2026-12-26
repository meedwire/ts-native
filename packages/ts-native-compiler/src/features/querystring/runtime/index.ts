/**
 * native:querystring runtime: Node's querystring module over core.ts (parse,
 * stringify, escape, unescape, and their aliases decode/encode) plus
 * `unescapeBuffer`, the one export that needs native:buffer. The module object
 * is mutable, as in Node: assigning `escape`/`unescape` changes stringify and
 * parse. Top-level names carry the __ntsc_querystring_ prefix.
 */
import { __ntsc_buffer_Buffer, __ntsc_buffer_from_byte_string } from "native:buffer";
import {
  __ntsc_querystring_escape,
  __ntsc_querystring_parse,
  __ntsc_querystring_state,
  __ntsc_querystring_stringify,
  __ntsc_querystring_unescape,
  __ntsc_querystring_unescape_bytes,
} from "./core.ts";

/** Node's unescapeBuffer(s, decodeSpaces): the bytes of `s` with its valid %XX decoded. */
function __ntsc_querystring_unescapeBuffer(text: string, decodeSpaces?: unknown): __ntsc_buffer_Buffer {
  return __ntsc_buffer_from_byte_string(__ntsc_querystring_unescape_bytes(text, !!decodeSpaces));
}

const __ntsc_querystring = {
  unescapeBuffer: __ntsc_querystring_unescapeBuffer,
  unescape: __ntsc_querystring_unescape,
  escape: __ntsc_querystring_escape,
  stringify: __ntsc_querystring_stringify,
  encode: __ntsc_querystring_stringify,
  parse: __ntsc_querystring_parse,
  decode: __ntsc_querystring_parse,
};
__ntsc_querystring_state.module = __ntsc_querystring;
__ntsc_querystring_state.escape = __ntsc_querystring.escape;
__ntsc_querystring_state.unescape = __ntsc_querystring.unescape;

export {
  __ntsc_querystring_parse as decode,
  __ntsc_querystring_stringify as encode,
  __ntsc_querystring_escape as escape,
  __ntsc_querystring_parse as parse,
  __ntsc_querystring_stringify as stringify,
  __ntsc_querystring_unescape as unescape,
  __ntsc_querystring_unescapeBuffer as unescapeBuffer,
  // Raw names for native:url.
  __ntsc_querystring_parse,
  __ntsc_querystring_stringify,
};
export default __ntsc_querystring;
