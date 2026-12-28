/** What macOS and Linux share: getloadavg(3), and getifaddrs(3) as Node's networkInterfaces. `struct ifaddrs`: next 0, name 8, flags 16, address 24, mask 32. */
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_array_push_native, __ntsc_string_from_bytes_native } from "native:ts";
import { __ntsc_os_os_AF_INET6, __ntsc_os_os_AF_LINK, __ntsc_os_os_family, __ntsc_os_os_mac_offset } from "./os-os.ts";
import type { __NtscOsAddress } from "./shapes.ts";

const __ntsc_os_net = foreign.lib("c");
const __ntsc_os_net_malloc = __ntsc_os_net.fn<(size: usize) => ptr>("malloc");
const __ntsc_os_net_free = __ntsc_os_net.fn<(address: ptr) => void>("free");
const __ntsc_os_net_load = __ntsc_os_net.fn<(into: ptr, count: i32) => i32>("getloadavg");
const __ntsc_os_net_all = __ntsc_os_net.fn<(into: ptr) => i32>("getifaddrs");
const __ntsc_os_net_all_free = __ntsc_os_net.fn<(list: ptr) => void>("freeifaddrs");
const __ntsc_os_net_text = __ntsc_os_net.fn<(family: i32, from: ptr, to: ptr, size: u32) => ptr>("inet_ntop");

const __NTSC_OS_AF_INET = 2;
/** IFF_UP and IFF_RUNNING: Node only lists the interfaces that work. */
const __NTSC_OS_IFF_WORKS = 0x41;
const __NTSC_OS_IFF_LOOPBACK = 8;
const __NTSC_OS_HEX = "0123456789abcdef";

export function __ntsc_os_loadavg(): number[] {
  const loads = __ntsc_os_net_malloc(24);
  const got = __ntsc_os_net_load(loads, 3);
  const result = [got > 0 ? mem.readF64(loads, 0) : 0, got > 1 ? mem.readF64(loads, 8) : 0, got > 2 ? mem.readF64(loads, 16) : 0];
  __ntsc_os_net_free(loads);
  return result;
}

function __ntsc_os_net_c_string(address: ptr): string {
  let length = 0;
  while (mem.readU8(address, length) !== 0) length += 1;
  return length > 0 ? __ntsc_string_from_bytes_native(mem.addr(address), length) : "";
}

/** The text of the address inside a sockaddr. */
function __ntsc_os_net_address(family: number, socket: ptr): string {
  const room = 64;
  const text = __ntsc_os_net_malloc(room);
  const written = __ntsc_os_net_text(family, mem.addr(socket) + (family === __NTSC_OS_AF_INET ? 4 : 8), text, room);
  const value = mem.addr(written) === 0 ? "" : __ntsc_os_net_c_string(text);
  __ntsc_os_net_free(text);
  return value;
}

/** How many bits of the mask are on, or -1 when one that is on comes after one that is off: no `/n` says it. */
function __ntsc_os_net_prefix(family: number, mask: ptr): number {
  const start = family === __NTSC_OS_AF_INET ? 4 : 8;
  const size = family === __NTSC_OS_AF_INET ? 4 : 16;
  let bits = 0;
  let ended = false;
  for (let at = 0; at < size * 8; at += 1) {
    const on = ((mem.readU8(mask, start + (at >> 3)) >> (7 - (at & 7))) & 1) === 1;
    if (on && ended) return -1;
    if (on) bits += 1;
    else ended = true;
  }
  return bits;
}

function __ntsc_os_net_mac(list: ptr, name: string): string {
  for (let entry = list; mem.addr(entry) !== 0; entry = mem.readPtr(entry, 0)) {
    const socket = mem.readPtr(entry, 24);
    if (mem.addr(socket) === 0 || __ntsc_os_os_family(socket) !== __ntsc_os_os_AF_LINK || __ntsc_os_net_c_string(mem.readPtr(entry, 8)) !== name) continue;
    const start = __ntsc_os_os_mac_offset(socket);
    if (start === 0) break;
    const parts: string[] = [];
    for (let at = 0; at < 6; at += 1) {
      const byte = mem.readU8(socket, start + at);
      __ntsc_array_push_native(parts, __NTSC_OS_HEX.charAt(byte >> 4) + __NTSC_OS_HEX.charAt(byte & 15));
    }
    return parts.join(":");
  }
  return "00:00:00:00:00:00";
}

export function __ntsc_os_networkInterfaces(): Record<string, __NtscOsAddress[]> {
  const found: Record<string, __NtscOsAddress[]> = {};
  const head = __ntsc_os_net_malloc(8);
  if (__ntsc_os_net_all(head) !== 0) {
    __ntsc_os_net_free(head);
    throw new Error("native:os: networkInterfaces: o sistema não informou as interfaces de rede");
  }
  const list = mem.readPtr(head, 0);
  __ntsc_os_net_free(head);
  for (let entry = list; mem.addr(entry) !== 0; entry = mem.readPtr(entry, 0)) {
    const flags = mem.readU32(entry, 16);
    const socket = mem.readPtr(entry, 24);
    if ((flags & __NTSC_OS_IFF_WORKS) !== __NTSC_OS_IFF_WORKS || mem.addr(socket) === 0) continue;
    const family = __ntsc_os_os_family(socket);
    if (family !== __NTSC_OS_AF_INET && family !== __ntsc_os_os_AF_INET6) continue;
    const mask = mem.readPtr(entry, 32);
    const name = __ntsc_os_net_c_string(mem.readPtr(entry, 8));
    const address = __ntsc_os_net_address(family, socket);
    const prefix = mem.addr(mask) === 0 ? -1 : __ntsc_os_net_prefix(family, mask);
    const item: __NtscOsAddress = {
      address,
      netmask: mem.addr(mask) === 0 ? "" : __ntsc_os_net_address(family, mask),
      family: family === __NTSC_OS_AF_INET ? "IPv4" : "IPv6",
      mac: __ntsc_os_net_mac(list, name),
      internal: (flags & __NTSC_OS_IFF_LOOPBACK) !== 0,
      cidr: prefix < 0 ? null : address + "/" + prefix,
    };
    if (family !== __NTSC_OS_AF_INET) item.scopeid = mem.readU32(socket, 24);
    const items = found[name];
    if (items === undefined) found[name] = [item];
    else __ntsc_array_push_native(items, item);
  }
  __ntsc_os_net_all_free(list);
  return found;
}
