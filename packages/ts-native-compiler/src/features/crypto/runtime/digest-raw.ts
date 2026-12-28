/**
 * The compression functions of SHA-1 and SHA-384/SHA-512 (FIPS 180-4) and of MD5
 * (RFC 1321) on raw machine words: `blocks` whole blocks from `data`, at any
 * address, into `state`, which keeps its words in the byte order of the digest.
 * Arithmetic is modulo 2^32 on every word size: a sum or left shift that may exceed
 * 32 bits is masked. SHA-512 works on 64-bit words where the machine has them and
 * on (high, low) pairs where it does not. The schedule is zeroed before the return.
 */
import { abi, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
"use raw";

const WORD = 4294967295;
const PAIRS = 16711935;

/** The bytes of a 32-bit word in the opposite order. */
function swapped(word: ptr): ptr {
  const halves = ((word & PAIRS) << 8) | ((word >>> 8) & PAIRS);
  return ((halves << 16) | (halves >>> 16)) & WORD;
}

// ---- SHA-1 -------------------------------------------------------------------

/** `schedule`: 320 bytes. */
export function sha1BlocksRaw(state: ptr, data: ptr, blocks: i32, schedule: ptr): void {
  let h0 = swapped(mem.readU32(state, 0)); let h1 = swapped(mem.readU32(state, 4)); let h2 = swapped(mem.readU32(state, 8));
  let h3 = swapped(mem.readU32(state, 12)); let h4 = swapped(mem.readU32(state, 16));
  for (let block = 0; block < blocks; block++) {
    const from = data + block * 64;
    for (let t = 0; t < 64; t += 4) mem.writeU32(schedule, t, swapped(mem.readU32(from, t)));
    for (let t = 64; t < 320; t += 4) {
      const mixed = mem.readU32(schedule, t - 12) ^ mem.readU32(schedule, t - 32) ^ mem.readU32(schedule, t - 56) ^ mem.readU32(schedule, t - 64);
      mem.writeU32(schedule, t, ((mixed << 1) | (mixed >>> 31)) & WORD);
    }
    let a = h0; let b = h1; let c = h2; let d = h3; let e = h4;
    for (let t = 0; t < 80; t += 4) {
      const next = (((a << 5) | (a >>> 27)) + (d ^ (b & (c ^ d))) + e + 1518500249 + mem.readU32(schedule, t)) & WORD;
      e = d; d = c; c = ((b << 30) | (b >>> 2)) & WORD; b = a; a = next;
    }
    for (let t = 80; t < 160; t += 4) {
      const next = (((a << 5) | (a >>> 27)) + (b ^ c ^ d) + e + 1859775393 + mem.readU32(schedule, t)) & WORD;
      e = d; d = c; c = ((b << 30) | (b >>> 2)) & WORD; b = a; a = next;
    }
    for (let t = 160; t < 240; t += 4) {
      const next = (((a << 5) | (a >>> 27)) + ((b & c) | (d & (b | c))) + e + 2400959708 + mem.readU32(schedule, t)) & WORD;
      e = d; d = c; c = ((b << 30) | (b >>> 2)) & WORD; b = a; a = next;
    }
    for (let t = 240; t < 320; t += 4) {
      const next = (((a << 5) | (a >>> 27)) + (b ^ c ^ d) + e + 3395469782 + mem.readU32(schedule, t)) & WORD;
      e = d; d = c; c = ((b << 30) | (b >>> 2)) & WORD; b = a; a = next;
    }
    h0 = (h0 + a) & WORD; h1 = (h1 + b) & WORD; h2 = (h2 + c) & WORD; h3 = (h3 + d) & WORD; h4 = (h4 + e) & WORD;
  }
  mem.writeU32(state, 0, swapped(h0)); mem.writeU32(state, 4, swapped(h1)); mem.writeU32(state, 8, swapped(h2));
  mem.writeU32(state, 12, swapped(h3)); mem.writeU32(state, 16, swapped(h4));
  mem.fill(schedule, 0, 320);
}
abi.c(sha1BlocksRaw);

// ---- MD5 ---------------------------------------------------------------------

/** `constants`: the 64 words T[i]. */
export function md5BlocksRaw(state: ptr, data: ptr, blocks: i32, constants: ptr): void {
  let h0 = mem.readU32(state, 0); let h1 = mem.readU32(state, 4); let h2 = mem.readU32(state, 8); let h3 = mem.readU32(state, 12);
  for (let block = 0; block < blocks; block++) {
    const from = data + block * 64;
    let a = h0; let b = h1; let c = h2; let d = h3;
    for (let i = 0; i < 64; i += 16) {
      let t = (a + (d ^ (b & (c ^ d))) + mem.readU32(from, i) + mem.readU32(constants, i)) & WORD;
      a = (b + ((t << 7) | (t >>> 25))) & WORD;
      t = (d + (c ^ (a & (b ^ c))) + mem.readU32(from, i + 4) + mem.readU32(constants, i + 4)) & WORD;
      d = (a + ((t << 12) | (t >>> 20))) & WORD;
      t = (c + (b ^ (d & (a ^ b))) + mem.readU32(from, i + 8) + mem.readU32(constants, i + 8)) & WORD;
      c = (d + ((t << 17) | (t >>> 15))) & WORD;
      t = (b + (a ^ (c & (d ^ a))) + mem.readU32(from, i + 12) + mem.readU32(constants, i + 12)) & WORD;
      b = (c + ((t << 22) | (t >>> 10))) & WORD;
    }
    for (let i = 0; i < 64; i += 16) {
      let t = (a + (c ^ (d & (b ^ c))) + mem.readU32(from, (i + 4) & 63) + mem.readU32(constants, i + 64)) & WORD;
      a = (b + ((t << 5) | (t >>> 27))) & WORD;
      t = (d + (b ^ (c & (a ^ b))) + mem.readU32(from, (i + 24) & 63) + mem.readU32(constants, i + 68)) & WORD;
      d = (a + ((t << 9) | (t >>> 23))) & WORD;
      t = (c + (a ^ (b & (d ^ a))) + mem.readU32(from, (i + 44) & 63) + mem.readU32(constants, i + 72)) & WORD;
      c = (d + ((t << 14) | (t >>> 18))) & WORD;
      t = (b + (d ^ (a & (c ^ d))) + mem.readU32(from, i) + mem.readU32(constants, i + 76)) & WORD;
      b = (c + ((t << 20) | (t >>> 12))) & WORD;
    }
    for (let i = 0; i < 64; i += 16) {
      let t = (a + (b ^ c ^ d) + mem.readU32(from, (84 - i) & 63) + mem.readU32(constants, i + 128)) & WORD;
      a = (b + ((t << 4) | (t >>> 28))) & WORD;
      t = (d + (a ^ b ^ c) + mem.readU32(from, (96 - i) & 63) + mem.readU32(constants, i + 132)) & WORD;
      d = (a + ((t << 11) | (t >>> 21))) & WORD;
      t = (c + (d ^ a ^ b) + mem.readU32(from, (108 - i) & 63) + mem.readU32(constants, i + 136)) & WORD;
      c = (d + ((t << 16) | (t >>> 16))) & WORD;
      t = (b + (c ^ d ^ a) + mem.readU32(from, (120 - i) & 63) + mem.readU32(constants, i + 140)) & WORD;
      b = (c + ((t << 23) | (t >>> 9))) & WORD;
    }
    for (let i = 0; i < 64; i += 16) {
      let t = (a + (c ^ (b | (d ^ WORD))) + mem.readU32(from, (64 - i) & 63) + mem.readU32(constants, i + 192)) & WORD;
      a = (b + ((t << 6) | (t >>> 26))) & WORD;
      t = (d + (b ^ (a | (c ^ WORD))) + mem.readU32(from, (92 - i) & 63) + mem.readU32(constants, i + 196)) & WORD;
      d = (a + ((t << 10) | (t >>> 22))) & WORD;
      t = (c + (a ^ (d | (b ^ WORD))) + mem.readU32(from, (120 - i) & 63) + mem.readU32(constants, i + 200)) & WORD;
      c = (d + ((t << 15) | (t >>> 17))) & WORD;
      t = (b + (d ^ (c | (a ^ WORD))) + mem.readU32(from, (84 - i) & 63) + mem.readU32(constants, i + 204)) & WORD;
      b = (c + ((t << 21) | (t >>> 11))) & WORD;
    }
    h0 = (h0 + a) & WORD; h1 = (h1 + b) & WORD; h2 = (h2 + c) & WORD; h3 = (h3 + d) & WORD;
  }
  mem.writeU32(state, 0, h0); mem.writeU32(state, 4, h1); mem.writeU32(state, 8, h2); mem.writeU32(state, 12, h3);
}
abi.c(md5BlocksRaw);

// ---- SHA-512 -----------------------------------------------------------------

/** `context`: the 80 round constants, low half first (640 bytes), then the schedule (640 bytes). */
export function sha512BlocksRaw(state: ptr, data: ptr, blocks: i32, context: ptr): void {
  if (mem.wordBytes() === 8) sha512Words(state, data, blocks, context);
  else sha512Pairs(state, data, blocks, context);
  mem.fill(context + 640, 0, 640);
}
abi.c(sha512BlocksRaw);

function load64(address: ptr, offset: i32): ptr {
  return (swapped(mem.readU32(address, offset)) << 32) | swapped(mem.readU32(address, offset + 4));
}

function add64(address: ptr, offset: i32, word: ptr): void {
  const sum = load64(address, offset) + word;
  mem.writeU32(address, offset, swapped((sum >>> 32) & WORD));
  mem.writeU32(address, offset + 4, swapped(sum & WORD));
}

function sha512Words(state: ptr, data: ptr, blocks: i32, constants: ptr): void {
  const schedule = constants + 640;
  for (let block = 0; block < blocks; block++) {
    const from = data + block * 128;
    for (let t = 0; t < 128; t += 8) mem.writePtr(schedule, t, load64(from, t));
    for (let t = 128; t < 640; t += 8) {
      const x = mem.readPtr(schedule, t - 120);
      const y = mem.readPtr(schedule, t - 16);
      const s0 = ((x >>> 1) | (x << 63)) ^ ((x >>> 8) | (x << 56)) ^ (x >>> 7);
      const s1 = ((y >>> 19) | (y << 45)) ^ ((y >>> 61) | (y << 3)) ^ (y >>> 6);
      mem.writePtr(schedule, t, mem.readPtr(schedule, t - 128) + s0 + mem.readPtr(schedule, t - 56) + s1);
    }
    let a = load64(state, 0); let b = load64(state, 8); let c = load64(state, 16); let d = load64(state, 24);
    let e = load64(state, 32); let f = load64(state, 40); let g = load64(state, 48); let h = load64(state, 56);
    for (let t = 0; t < 640; t += 8) {
      const sum1 = ((e >>> 14) | (e << 50)) ^ ((e >>> 18) | (e << 46)) ^ ((e >>> 41) | (e << 23));
      const first = h + sum1 + (g ^ (e & (f ^ g))) + mem.readPtr(constants, t) + mem.readPtr(schedule, t);
      const sum0 = ((a >>> 28) | (a << 36)) ^ ((a >>> 34) | (a << 30)) ^ ((a >>> 39) | (a << 25));
      const second = sum0 + ((a & b) | (c & (a | b)));
      h = g; g = f; f = e; e = d + first; d = c; c = b; b = a; a = first + second;
    }
    add64(state, 0, a); add64(state, 8, b); add64(state, 16, c); add64(state, 24, d);
    add64(state, 32, e); add64(state, 40, f); add64(state, 48, g); add64(state, 56, h);
  }
}

/** One half of a 64-bit rotation by 0 < count < 32: the high one of (high, low), the low one of (low, high). */
function turned(half: ptr, other: ptr, count: i32): ptr {
  return ((half >>> count) | (other << (32 - count))) & WORD;
}

/** What the sum of two 32-bit words carries out of them. */
function carried(a: ptr, b: ptr, sum: ptr): ptr {
  return (((a & b) | ((a | b) & (sum ^ WORD))) >>> 31) & 1;
}

/** Adds to the pair at `address`, low half first. */
function addPair(address: ptr, high: ptr, low: ptr): void {
  const before = mem.readU32(address, 0);
  const sum = (before + low) & WORD;
  mem.writeU32(address, 0, sum);
  mem.writeU32(address, 4, (mem.readU32(address, 4) + high + carried(before, low, sum)) & WORD);
}

function setPair(address: ptr, high: ptr, low: ptr): void {
  mem.writeU32(address, 0, low);
  mem.writeU32(address, 4, high);
}

/** The schedule is a ring of 16 pairs; the working pairs a..h and two sums come after it. */
function sha512Pairs(state: ptr, data: ptr, blocks: i32, constants: ptr): void {
  const ring = constants + 640;
  const work = ring + 128;
  const first = work + 64;
  const second = first + 8;
  for (let block = 0; block < blocks; block++) {
    const from = data + block * 128;
    for (let i = 0; i < 128; i += 8) setPair(ring + i, swapped(mem.readU32(from, i)), swapped(mem.readU32(from, i + 4)));
    for (let i = 0; i < 64; i += 8) setPair(work + i, swapped(mem.readU32(state, i)), swapped(mem.readU32(state, i + 4)));
    for (let t = 0; t < 640; t += 8) {
      const word = ring + (t & 127);
      if (t >= 128) {
        const xl = mem.readU32(ring, (t + 8) & 127); const xh = mem.readU32(ring, ((t + 8) & 127) + 4);
        const yl = mem.readU32(ring, (t + 112) & 127); const yh = mem.readU32(ring, ((t + 112) & 127) + 4);
        addPair(word, turned(xh, xl, 1) ^ turned(xh, xl, 8) ^ (xh >>> 7), turned(xl, xh, 1) ^ turned(xl, xh, 8) ^ turned(xl, xh, 7));
        addPair(word, turned(yh, yl, 19) ^ turned(yl, yh, 29) ^ (yh >>> 6), turned(yl, yh, 19) ^ turned(yh, yl, 29) ^ turned(yl, yh, 6));
        addPair(word, mem.readU32(ring, ((t + 72) & 127) + 4), mem.readU32(ring, (t + 72) & 127));
      }
      const al = mem.readU32(work, 0); const ah = mem.readU32(work, 4); const bl = mem.readU32(work, 8); const bh = mem.readU32(work, 12);
      const cl = mem.readU32(work, 16); const ch = mem.readU32(work, 20); const el = mem.readU32(work, 32); const eh = mem.readU32(work, 36);
      const fl = mem.readU32(work, 40); const fh = mem.readU32(work, 44); const gl = mem.readU32(work, 48); const gh = mem.readU32(work, 52);
      setPair(first, mem.readU32(work, 60), mem.readU32(work, 56));
      addPair(first, turned(eh, el, 14) ^ turned(eh, el, 18) ^ turned(el, eh, 9), turned(el, eh, 14) ^ turned(el, eh, 18) ^ turned(eh, el, 9));
      addPair(first, gh ^ (eh & (fh ^ gh)), gl ^ (el & (fl ^ gl)));
      addPair(first, mem.readU32(constants, t + 4), mem.readU32(constants, t));
      addPair(first, mem.readU32(word, 4), mem.readU32(word, 0));
      setPair(second, turned(ah, al, 28) ^ turned(al, ah, 2) ^ turned(al, ah, 7), turned(al, ah, 28) ^ turned(ah, al, 2) ^ turned(ah, al, 7));
      addPair(second, (ah & bh) | (ch & (ah | bh)), (al & bl) | (cl & (al | bl)));
      setPair(work + 56, gh, gl);
      setPair(work + 48, fh, fl);
      setPair(work + 40, eh, el);
      setPair(work + 32, mem.readU32(work, 28), mem.readU32(work, 24));
      addPair(work + 32, mem.readU32(first, 4), mem.readU32(first, 0));
      setPair(work + 24, ch, cl);
      setPair(work + 16, bh, bl);
      setPair(work + 8, ah, al);
      setPair(work, mem.readU32(second, 4), mem.readU32(second, 0));
      addPair(work, mem.readU32(first, 4), mem.readU32(first, 0));
    }
    for (let i = 0; i < 64; i += 8) {
      addPair(work + i, swapped(mem.readU32(state, i)), swapped(mem.readU32(state, i + 4)));
      mem.writeU32(state, i, swapped(mem.readU32(work + i, 4)));
      mem.writeU32(state, i + 4, swapped(mem.readU32(work + i, 0)));
    }
  }
}
