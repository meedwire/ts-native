// Asks the system for a way to an address of far away, by a UDP socket, which sends nothing. The addresses are the ones kept for examples: no
// machine has them, and the way out is the same as for any other.
import { foreign } from "native:ffi";
import type { i32, ptr, u32 } from "native:ffi";
import { mem } from "native:mem";

const system = foreign.lib("c");
const socket = system.fn<(family: i32, kind: i32, protocol: i32) => i32>("socket");
const connect = system.fn<(socket: i32, address: ptr, bytes: u32) => i32>("connect");
const close = system.fn<(file: i32) => i32>("close");

const IPV4 = 2, DATAGRAM = 2, PORT = 9;

function reaches(family: number, address: Uint8Array): boolean {
  const way = socket(family, DATAGRAM, 0);
  if (way < 0) return false;
  try { return connect(way, mem.bytes(address), address.length) === 0; } finally { close(way); }
}

/** `ipv6` is the number of the family in the system, and `sized` says if an address starts with its own size, as the ones of Apple do. */
export function reachesOut(ipv6: number, sized: boolean): boolean {
  const near = new Uint8Array(16), far = new Uint8Array(28);
  near.set([sized ? near.length : IPV4, sized ? IPV4 : 0, 0, PORT, 192, 0, 2, 1]);
  far.set([sized ? far.length : ipv6, sized ? ipv6 : 0, 0, PORT, 0, 0, 0, 0, 0x20, 0x01, 0x0d, 0xb8]);
  far[23] = 1;
  return reaches(IPV4, near) || reaches(ipv6, far);
}
