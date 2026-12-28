/**
 * scrypt's memory-hard step (RFC 7914, scryptROMix over scryptBlockMix with
 * Salsa20/8) on raw machine words. Every target is little-endian, so blocks stay
 * in their byte order. Only the low 32 bits of a local count: what a sum or a shift
 * leaves above them is dropped by the store, and by the mask of the bits a rotation
 * brings down. The block scrypt reads back is chosen by the password: that is the
 * algorithm, not a leak of this implementation.
 */
import { abi, type i32, type ptr, type usize } from "native:ffi";
import { mem } from "native:mem";
"use raw";

/** scryptBlockMix: `blocks` (2r) 64-byte blocks from `input` to `output`, even ones first. */
function blockMix(input: ptr, output: ptr, blocks: i32): void {
  const half = (blocks >>> 1) * 64;
  const last = input + (blocks - 1) * 64;
  let x0 = mem.readU32(last, 0); let x1 = mem.readU32(last, 4); let x2 = mem.readU32(last, 8); let x3 = mem.readU32(last, 12);
  let x4 = mem.readU32(last, 16); let x5 = mem.readU32(last, 20); let x6 = mem.readU32(last, 24); let x7 = mem.readU32(last, 28);
  let x8 = mem.readU32(last, 32); let x9 = mem.readU32(last, 36); let x10 = mem.readU32(last, 40); let x11 = mem.readU32(last, 44);
  let x12 = mem.readU32(last, 48); let x13 = mem.readU32(last, 52); let x14 = mem.readU32(last, 56); let x15 = mem.readU32(last, 60);
  for (let block = 0; block < blocks; block++) {
    const from = input + block * 64;
    const to = output + (block >>> 1) * 64 + (block & 1) * half;
    x0 ^= mem.readU32(from, 0); x1 ^= mem.readU32(from, 4); x2 ^= mem.readU32(from, 8); x3 ^= mem.readU32(from, 12);
    x4 ^= mem.readU32(from, 16); x5 ^= mem.readU32(from, 20); x6 ^= mem.readU32(from, 24); x7 ^= mem.readU32(from, 28);
    x8 ^= mem.readU32(from, 32); x9 ^= mem.readU32(from, 36); x10 ^= mem.readU32(from, 40); x11 ^= mem.readU32(from, 44);
    x12 ^= mem.readU32(from, 48); x13 ^= mem.readU32(from, 52); x14 ^= mem.readU32(from, 56); x15 ^= mem.readU32(from, 60);
    // The block before the rounds, added back after them.
    mem.writeU32(to, 0, x0); mem.writeU32(to, 4, x1); mem.writeU32(to, 8, x2); mem.writeU32(to, 12, x3);
    mem.writeU32(to, 16, x4); mem.writeU32(to, 20, x5); mem.writeU32(to, 24, x6); mem.writeU32(to, 28, x7);
    mem.writeU32(to, 32, x8); mem.writeU32(to, 36, x9); mem.writeU32(to, 40, x10); mem.writeU32(to, 44, x11);
    mem.writeU32(to, 48, x12); mem.writeU32(to, 52, x13); mem.writeU32(to, 56, x14); mem.writeU32(to, 60, x15);
    for (let round = 0; round < 4; round++) {
      let t = x0 + x12; x4 ^= (t << 7) ^ ((t >>> 25) & 127);
      t = x5 + x1; x9 ^= (t << 7) ^ ((t >>> 25) & 127);
      t = x10 + x6; x14 ^= (t << 7) ^ ((t >>> 25) & 127);
      t = x15 + x11; x3 ^= (t << 7) ^ ((t >>> 25) & 127);
      t = x4 + x0; x8 ^= (t << 9) ^ ((t >>> 23) & 511);
      t = x9 + x5; x13 ^= (t << 9) ^ ((t >>> 23) & 511);
      t = x14 + x10; x2 ^= (t << 9) ^ ((t >>> 23) & 511);
      t = x3 + x15; x7 ^= (t << 9) ^ ((t >>> 23) & 511);
      t = x8 + x4; x12 ^= (t << 13) ^ ((t >>> 19) & 8191);
      t = x13 + x9; x1 ^= (t << 13) ^ ((t >>> 19) & 8191);
      t = x2 + x14; x6 ^= (t << 13) ^ ((t >>> 19) & 8191);
      t = x7 + x3; x11 ^= (t << 13) ^ ((t >>> 19) & 8191);
      t = x12 + x8; x0 ^= (t << 18) ^ ((t >>> 14) & 262143);
      t = x1 + x13; x5 ^= (t << 18) ^ ((t >>> 14) & 262143);
      t = x6 + x2; x10 ^= (t << 18) ^ ((t >>> 14) & 262143);
      t = x11 + x7; x15 ^= (t << 18) ^ ((t >>> 14) & 262143);
      t = x0 + x3; x1 ^= (t << 7) ^ ((t >>> 25) & 127);
      t = x5 + x4; x6 ^= (t << 7) ^ ((t >>> 25) & 127);
      t = x10 + x9; x11 ^= (t << 7) ^ ((t >>> 25) & 127);
      t = x15 + x14; x12 ^= (t << 7) ^ ((t >>> 25) & 127);
      t = x1 + x0; x2 ^= (t << 9) ^ ((t >>> 23) & 511);
      t = x6 + x5; x7 ^= (t << 9) ^ ((t >>> 23) & 511);
      t = x11 + x10; x8 ^= (t << 9) ^ ((t >>> 23) & 511);
      t = x12 + x15; x13 ^= (t << 9) ^ ((t >>> 23) & 511);
      t = x2 + x1; x3 ^= (t << 13) ^ ((t >>> 19) & 8191);
      t = x7 + x6; x4 ^= (t << 13) ^ ((t >>> 19) & 8191);
      t = x8 + x11; x9 ^= (t << 13) ^ ((t >>> 19) & 8191);
      t = x13 + x12; x14 ^= (t << 13) ^ ((t >>> 19) & 8191);
      t = x3 + x2; x0 ^= (t << 18) ^ ((t >>> 14) & 262143);
      t = x4 + x7; x5 ^= (t << 18) ^ ((t >>> 14) & 262143);
      t = x9 + x8; x10 ^= (t << 18) ^ ((t >>> 14) & 262143);
      t = x14 + x13; x15 ^= (t << 18) ^ ((t >>> 14) & 262143);
    }
    x0 += mem.readU32(to, 0); x1 += mem.readU32(to, 4);
    x2 += mem.readU32(to, 8); x3 += mem.readU32(to, 12);
    x4 += mem.readU32(to, 16); x5 += mem.readU32(to, 20);
    x6 += mem.readU32(to, 24); x7 += mem.readU32(to, 28);
    x8 += mem.readU32(to, 32); x9 += mem.readU32(to, 36);
    x10 += mem.readU32(to, 40); x11 += mem.readU32(to, 44);
    x12 += mem.readU32(to, 48); x13 += mem.readU32(to, 52);
    x14 += mem.readU32(to, 56); x15 += mem.readU32(to, 60);
    mem.writeU32(to, 0, x0); mem.writeU32(to, 4, x1); mem.writeU32(to, 8, x2); mem.writeU32(to, 12, x3);
    mem.writeU32(to, 16, x4); mem.writeU32(to, 20, x5); mem.writeU32(to, 24, x6); mem.writeU32(to, 28, x7);
    mem.writeU32(to, 32, x8); mem.writeU32(to, 36, x9); mem.writeU32(to, 40, x10); mem.writeU32(to, 44, x11);
    mem.writeU32(to, 48, x12); mem.writeU32(to, 52, x13); mem.writeU32(to, 56, x14); mem.writeU32(to, 60, x15);
  }
}

/**
 * scryptROMix of the 128r bytes at `block`, in place. `table` holds N + 2 blocks of
 * 128r bytes: V[0..N], where V[N] is the running block, and one more for its mix.
 * `cost` is N, a power of two; `blocks` is 2r.
 */
export function scryptRomixRaw(block: ptr, table: ptr, cost: usize, blocks: i32): void {
  const size = blocks * 64;
  mem.copy(table, block, size);
  // Each block is mixed straight into the next one's place.
  for (let i = 0; i < cost; i++) blockMix(table + i * size, table + (i + 1) * size, blocks);
  const running = table + cost * size;
  const mixed = running + size;
  for (let i = 0; i < cost; i += 2) {
    xorBlock(running, table + (mem.readU32(running, size - 64) & (cost - 1)) * size, size);
    blockMix(running, mixed, blocks);
    xorBlock(mixed, table + (mem.readU32(mixed, size - 64) & (cost - 1)) * size, size);
    blockMix(mixed, running, blocks);
  }
  mem.copy(block, running, size);
}
abi.c(scryptRomixRaw);

function xorBlock(target: ptr, source: ptr, size: i32): void {
  const word = mem.wordBytes();
  for (let offset = 0; offset < size; offset += 4 * word) {
    const second = offset + word;
    const third = second + word;
    const fourth = third + word;
    mem.writePtr(target, offset, mem.readPtr(target, offset) ^ mem.readPtr(source, offset));
    mem.writePtr(target, second, mem.readPtr(target, second) ^ mem.readPtr(source, second));
    mem.writePtr(target, third, mem.readPtr(target, third) ^ mem.readPtr(source, third));
    mem.writePtr(target, fourth, mem.readPtr(target, fourth) ^ mem.readPtr(source, fourth));
  }
}
