/** native:os on Darwin: uname (five 256-byte fields) and gethostname. */
import { foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_string_from_bytes_native } from "native:ts";

const __ntsc_os_darwin = foreign.lib("c");
const __ntsc_os_darwin_malloc = __ntsc_os_darwin.fn<(size: usize) => ptr>("malloc");
const __ntsc_os_darwin_free = __ntsc_os_darwin.fn<(address: ptr) => void>("free");
const __ntsc_os_darwin_uname = __ntsc_os_darwin.fn<(name: ptr) => i32>("uname");
const __ntsc_os_darwin_gethostname = __ntsc_os_darwin.fn<(name: ptr, size: usize) => i32>("gethostname");

export const __ntsc_os_os_platform = "darwin";
export const __ntsc_os_os_type = "Darwin";

function __ntsc_os_darwin_c_string(address: ptr, offset: number, max: number): string {
  let length = 0;
  while (length < max && mem.readU8(address, offset + length) !== 0) length += 1;
  return length > 0 ? __ntsc_string_from_bytes_native(mem.addr(address) + offset, length) : "";
}

/** utsname field `field` (0 sysname, 1 nodename, 2 release, 3 version, 4 machine). */
export function __ntsc_os_os_uname(field: number): string {
  const name = __ntsc_os_darwin_malloc(5 * 256);
  const value = __ntsc_os_darwin_uname(name) === 0 ? __ntsc_os_darwin_c_string(name, field * 256, 256) : "";
  __ntsc_os_darwin_free(name);
  return value;
}

export function __ntsc_os_os_hostname(): string {
  const name = __ntsc_os_darwin_malloc(256);
  const value = __ntsc_os_darwin_gethostname(name, 256) === 0 ? __ntsc_os_darwin_c_string(name, 0, 256) : "";
  __ntsc_os_darwin_free(name);
  return value;
}
