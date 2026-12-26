/** Byte strings and Bytes, one copy for the runtimes of native:crypto and native:tls. */
import { mem } from "native:mem";
import { __ntsc_string_data_address_native, __ntsc_string_from_bytes_native } from "native:ts";
import { Bytes } from "../../tls/runtime/core/bytes";

/** A byte string's bytes as owned Bytes. */
export function __ntsc_crypto_bytes(text: string): Bytes {
  const bytes = new Bytes(text.byteLength > 0 ? text.byteLength : 1);
  if (text.byteLength > 0) {
    mem.copy(bytes.data, __ntsc_string_data_address_native(text), text.byteLength);
    bytes.length = text.byteLength;
  }
  return bytes;
}

/** Bytes as a byte string. */
export function __ntsc_crypto_text(bytes: Bytes): string {
  return bytes.length > 0 ? __ntsc_string_from_bytes_native(mem.addr(bytes.data), bytes.length) : "";
}
