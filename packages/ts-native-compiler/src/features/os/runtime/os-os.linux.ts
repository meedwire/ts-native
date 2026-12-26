/** native:os on Linux: uname (struct utsname: six 65-byte fields, measured on arm64) and gethostname. */
import { foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_string_from_bytes_native } from "native:ts";

const __ntsc_os_linux = foreign.lib("c");
const __ntsc_os_linux_malloc = __ntsc_os_linux.fn<(size: usize) => ptr>("malloc");
const __ntsc_os_linux_free = __ntsc_os_linux.fn<(address: ptr) => void>("free");
const __ntsc_os_linux_uname = __ntsc_os_linux.fn<(name: ptr) => i32>("uname");
const __ntsc_os_linux_gethostname = __ntsc_os_linux.fn<(name: ptr, size: usize) => i32>("gethostname");

export const __ntsc_os_os_platform = "linux";
export const __ntsc_os_os_type = "Linux";

function __ntsc_os_linux_c_string(address: ptr, offset: number, max: number): string {
  let length = 0;
  while (length < max && mem.readU8(address, offset + length) !== 0) length += 1;
  return length > 0 ? __ntsc_string_from_bytes_native(mem.addr(address) + offset, length) : "";
}

/** utsname field `field` (0 sysname, 1 nodename, 2 release, 3 version, 4 machine); Linux fields are 65 bytes, not Darwin's 256. */
export function __ntsc_os_os_uname(field: number): string {
  const name = __ntsc_os_linux_malloc(6 * 65 + 8);
  const value = __ntsc_os_linux_uname(name) === 0 ? __ntsc_os_linux_c_string(name, field * 65, 65) : "";
  __ntsc_os_linux_free(name);
  return value;
}

export function __ntsc_os_os_hostname(): string {
  const name = __ntsc_os_linux_malloc(256);
  const value = __ntsc_os_linux_gethostname(name, 256) === 0 ? __ntsc_os_linux_c_string(name, 0, 256) : "";
  __ntsc_os_linux_free(name);
  return value;
}
