/** RFC 7748 X25519 on the raw-word ladder of x25519-raw.ts. Experimental, not audited. */
import { foreign, type ptr } from "native:ffi";
import { mem } from "native:mem";
import { Bytes } from "../bytes";
import { copyBytes, wipe, zeroBytes } from "../tls/crypto";
import { x25519LadderRaw } from "./x25519-raw";

/** Fifteen 32-byte elements and the 64-byte product (layout in x25519-raw.ts). */
const X25519_ARENA_BYTES = 576;
const invokeLadder = foreign.indirect<(scalar: ptr, point: ptr, output: ptr, arena: ptr) => void>();
const ladderAddress = foreign.addressOf(x25519LadderRaw);

/** Borrows scalar/u-coordinate; caller owns returned 32-byte value. */
export function x25519(scalar: Bytes, point: Bytes): Bytes {
  if (scalar.length !== 32 || point.length !== 32) throw new Error("TLS_X25519_LENGTH");
  // The arena holds secret-derived field elements; the clamped key is secret too.
  const arena = zeroBytes(X25519_ARENA_BYTES, "erase");
  let key: Bytes | null = null;
  let output: Bytes | null = null;
  try {
    key = copyBytes(scalar, 0, -1, "erase");
    mem.writeU8(key.data, 0, mem.readU8(key.data, 0) & 248);
    mem.writeU8(key.data, 31, (mem.readU8(key.data, 31) & 127) | 64);
    output = zeroBytes(32, "erase");
    invokeLadder(ladderAddress, key.data, point.data, output.data, arena.data);
    let nonzero = 0;
    for (let i = 0; i < 32; i++) nonzero = nonzero | mem.readU8(output.data, i);
    if (nonzero === 0) throw new Error("TLS_X25519_LOW_ORDER");
    const result = output;
    output = null;
    return result;
  } finally {
    if (output !== null) output.close();
    if (key !== null) key.close();
    arena.close();
  }
}

export function x25519Base(scalar: Bytes): Bytes {
  const base = zeroBytes(32);
  try {
    mem.writeU8(base.data, 0, 9);
    return x25519(scalar, base);
  } finally { wipe(base); }
}
