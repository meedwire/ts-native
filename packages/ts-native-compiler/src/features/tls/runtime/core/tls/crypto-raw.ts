/**
 * Software engine for the TLS symmetric primitives, on raw machine words: the
 * CPUs without (or with disabled) native:crypto kernels, ARMv7 among them. Same
 * contracts as the native:crypto kernels (packages/ts-native-compiler/src/features/crypto/
 * README.md), plus caller-owned scratch. Arithmetic is modulo 2^32 on every word
 * size: a sum or left shift that may exceed 32 bits is masked, which is free on
 * 32-bit words. No table is indexed by secret data (the AES S-box is the
 * Boyar–Peralta circuit on bit planes) and nothing branches on secrets: loops
 * run on public counts and selections are masks.
 */
import { abi, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
"use raw";

const WORD = 4294967295;
const BYTE = 255;

function loadBigEndian(address: ptr, offset: i32): i32 {
  return (mem.readU8(address, offset) << 24) | (mem.readU8(address, offset + 1) << 16) |
    (mem.readU8(address, offset + 2) << 8) | mem.readU8(address, offset + 3);
}

function storeBigEndian(address: ptr, offset: i32, word: i32): void {
  mem.writeU8(address, offset, (word >>> 24) & BYTE);
  mem.writeU8(address, offset + 1, (word >>> 16) & BYTE);
  mem.writeU8(address, offset + 2, (word >>> 8) & BYTE);
  mem.writeU8(address, offset + 3, word & BYTE);
}

// ---- SHA-256 -----------------------------------------------------------------

/**
 * FIPS 180-4 compression of `blocks` 64-byte blocks into the big-endian state.
 * `context`: the 64 round constants as native u32 (256 bytes), then the 64-word
 * schedule (256 bytes), which is zeroed before return.
 */
export function sha256BlocksRaw(state: ptr, data: ptr, blocks: i32, context: ptr): void {
  const schedule = context + 256;
  for (let block = 0; block < blocks; block++) {
    const base = block * 64;
    for (let t = 0; t < 16; t++) mem.writeU32(schedule, t * 4, loadBigEndian(data, base + t * 4) & WORD);
    for (let t = 16; t < 64; t++) {
      const x = mem.readU32(schedule, (t - 15) * 4);
      const y = mem.readU32(schedule, (t - 2) * 4);
      const s0 = (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) & WORD;
      const s1 = (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10)) & WORD;
      mem.writeU32(schedule, t * 4,
        (mem.readU32(schedule, (t - 16) * 4) + s0 + mem.readU32(schedule, (t - 7) * 4) + s1) & WORD);
    }
    let a = loadBigEndian(state, 0) & WORD; let b = loadBigEndian(state, 4) & WORD;
    let c = loadBigEndian(state, 8) & WORD; let d = loadBigEndian(state, 12) & WORD;
    let e = loadBigEndian(state, 16) & WORD; let f = loadBigEndian(state, 20) & WORD;
    let g = loadBigEndian(state, 24) & WORD; let h = loadBigEndian(state, 28) & WORD;
    for (let t = 0; t < 64; t++) {
      const sum1 = (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) & WORD;
      const choice = (e & f) ^ ((e ^ WORD) & g);
      const first = (h + sum1 + choice + mem.readU32(context, t * 4) + mem.readU32(schedule, t * 4)) & WORD;
      const sum0 = (((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) & WORD;
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const second = (sum0 + majority) & WORD;
      h = g; g = f; f = e; e = (d + first) & WORD; d = c; c = b; b = a; a = (first + second) & WORD;
    }
    storeBigEndian(state, 0, (loadBigEndian(state, 0) + a) & WORD);
    storeBigEndian(state, 4, (loadBigEndian(state, 4) + b) & WORD);
    storeBigEndian(state, 8, (loadBigEndian(state, 8) + c) & WORD);
    storeBigEndian(state, 12, (loadBigEndian(state, 12) + d) & WORD);
    storeBigEndian(state, 16, (loadBigEndian(state, 16) + e) & WORD);
    storeBigEndian(state, 20, (loadBigEndian(state, 20) + f) & WORD);
    storeBigEndian(state, 24, (loadBigEndian(state, 24) + g) & WORD);
    storeBigEndian(state, 28, (loadBigEndian(state, 28) + h) & WORD);
  }
  for (let t = 0; t < 64; t++) mem.writeU32(schedule, t * 4, 0);
}
abi.c(sha256BlocksRaw);

// ---- AES-128 -----------------------------------------------------------------
// Context: 176 bytes of round keys (FIPS-197 order, what the hardware kernels
// read), then scratch: state (16), shifted (16), eight u32 bit planes (32) and
// a keystream block (16): 256 bytes in all.
const STATE = 176;
const SHIFTED = 192;
const PLANES = 208;
const KEYSTREAM = 240;

/*
 * Copyright (c) 2016 Thomas Pornin <pornin@bolet.org>
 *
 * Permission is hereby granted, free of charge, to any person obtaining
 * a copy of this software and associated documentation files (the
 * "Software"), to deal in the Software without restriction, including
 * without limitation the rights to use, copy, modify, merge, publish,
 * distribute, sublicense, and/or sell copies of the Software, and to
 * permit persons to whom the Software is furnished to do so, subject to
 * the following conditions:
 *
 * The above copyright notice and this permission notice shall be
 * included in all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
 * EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
 * MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
 * IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
 * CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
 * TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
 * SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */
/** Boyar–Peralta S-box (from BearSSL aes_ct, notice above) on eight 32-bit bit planes (plane b holds bit b of every lane). */
function aesSboxPlanesRaw(planes: ptr): void {
  const x0 = mem.readU32(planes, 28); const x1 = mem.readU32(planes, 24);
  const x2 = mem.readU32(planes, 20); const x3 = mem.readU32(planes, 16);
  const x4 = mem.readU32(planes, 12); const x5 = mem.readU32(planes, 8);
  const x6 = mem.readU32(planes, 4); const x7 = mem.readU32(planes, 0);
  const y14 = x3 ^ x5; const y13 = x0 ^ x6; const y9 = x0 ^ x3; const y8 = x0 ^ x5;
  const t0 = x1 ^ x2; const y1 = t0 ^ x7; const y4 = y1 ^ x3; const y12 = y13 ^ y14;
  const y2 = y1 ^ x0; const y5 = y1 ^ x6; const y3 = y5 ^ y8; const t1 = x4 ^ y12;
  const y15 = t1 ^ x5; const y20 = t1 ^ x1; const y6 = y15 ^ x7; const y10 = y15 ^ t0;
  const y11 = y20 ^ y9; const y7 = x7 ^ y11; const y17 = y10 ^ y11; const y19 = y10 ^ y8;
  const y16 = t0 ^ y11; const y21 = y13 ^ y16; const y18 = x0 ^ y16;
  const t2 = y12 & y15; const t3 = y3 & y6; const t4 = t3 ^ t2; const t5 = y4 & x7;
  const t6 = t5 ^ t2; const t7 = y13 & y16; const t8 = y5 & y1; const t9 = t8 ^ t7;
  const t10 = y2 & y7; const t11 = t10 ^ t7; const t12 = y9 & y11; const t13 = y14 & y17;
  const t14 = t13 ^ t12; const t15 = y8 & y10; const t16 = t15 ^ t12; const t17 = t4 ^ t14;
  const t18 = t6 ^ t16; const t19 = t9 ^ t14; const t20 = t11 ^ t16; const t21 = t17 ^ y20;
  const t22 = t18 ^ y19; const t23 = t19 ^ y21; const t24 = t20 ^ y18; const t25 = t21 ^ t22;
  const t26 = t21 & t23; const t27 = t24 ^ t26; const t28 = t25 & t27; const t29 = t28 ^ t22;
  const t30 = t23 ^ t24; const t31 = t22 ^ t26; const t32 = t31 & t30; const t33 = t32 ^ t24;
  const t34 = t23 ^ t33; const t35 = t27 ^ t33; const t36 = t24 & t35; const t37 = t36 ^ t34;
  const t38 = t27 ^ t36; const t39 = t29 & t38; const t40 = t25 ^ t39; const t41 = t40 ^ t37;
  const t42 = t29 ^ t33; const t43 = t29 ^ t40; const t44 = t33 ^ t37; const t45 = t42 ^ t41;
  const z0 = t44 & y15; const z1 = t37 & y6; const z2 = t33 & x7; const z3 = t43 & y16;
  const z4 = t40 & y1; const z5 = t29 & y7; const z6 = t42 & y11; const z7 = t45 & y17;
  const z8 = t41 & y10; const z9 = t44 & y12; const z10 = t37 & y3; const z11 = t33 & y4;
  const z12 = t43 & y13; const z13 = t40 & y5; const z14 = t29 & y2; const z15 = t42 & y9;
  const z16 = t45 & y14; const z17 = t41 & y8;
  const t46 = z15 ^ z16; const t47 = z10 ^ z11; const t48 = z5 ^ z13; const t49 = z9 ^ z10;
  const t50 = z2 ^ z12; const t51 = z2 ^ z5; const t52 = z7 ^ z8; const t53 = z0 ^ z3;
  const t54 = z6 ^ z7; const t55 = z16 ^ z17; const t56 = z12 ^ t48; const t57 = t50 ^ t53;
  const t58 = z4 ^ t46; const t59 = z3 ^ t54; const t60 = t46 ^ t57; const t61 = z14 ^ t57;
  const t62 = t52 ^ t58; const t63 = t49 ^ t58; const t64 = z4 ^ t59; const t65 = t61 ^ t62;
  const t66 = z1 ^ t63;
  const s0 = t59 ^ t63; const s6 = t56 ^ (t62 ^ WORD); const s7 = t48 ^ (t60 ^ WORD);
  const t67 = t64 ^ t65; const s3 = t53 ^ t66; const s4 = t51 ^ t66; const s5 = t47 ^ t65;
  const s1 = t64 ^ (s3 ^ WORD); const s2 = t55 ^ (t67 ^ WORD);
  mem.writeU32(planes, 28, s0 & WORD); mem.writeU32(planes, 24, s1 & WORD);
  mem.writeU32(planes, 20, s2 & WORD); mem.writeU32(planes, 16, s3 & WORD);
  mem.writeU32(planes, 12, s4 & WORD); mem.writeU32(planes, 8, s5 & WORD);
  mem.writeU32(planes, 4, s6 & WORD); mem.writeU32(planes, 0, s7 & WORD);
}

/** Spread `count` bytes into the lanes of the bit planes, apply the S-box, gather back. */
function aesSubstitute(planes: ptr, input: ptr, output: ptr, count: i32, shiftRows: i32): void {
  for (let bit = 0; bit < 8; bit++) mem.writeU32(planes, bit * 4, 0);
  for (let lane = 0; lane < count; lane++) {
    // ShiftRows reads byte (column + row) mod 4 of row `row` for lane column*4+row.
    const source = shiftRows * ((((lane >>> 2) + (lane & 3)) & 3) * 4 + (lane & 3)) + (1 - shiftRows) * lane;
    const value = mem.readU8(input, source);
    for (let bit = 0; bit < 8; bit++) {
      mem.writeU32(planes, bit * 4, mem.readU32(planes, bit * 4) | (((value >>> bit) & 1) << lane));
    }
  }
  aesSboxPlanesRaw(planes);
  for (let lane = 0; lane < count; lane++) {
    let value = 0;
    for (let bit = 0; bit < 8; bit++) value = value | (((mem.readU32(planes, bit * 4) >>> lane) & 1) << bit);
    mem.writeU8(output, lane, value);
  }
}

function xtime(value: i32): i32 {
  return ((value << 1) ^ (((value >>> 7) & 1) * 27)) & BYTE;
}

/** 16-byte key -> 176-byte schedule at the head of `context`. */
export function aes128ExpandKeyRaw(key: ptr, context: ptr): void {
  for (let i = 0; i < 16; i++) mem.writeU8(context, i, mem.readU8(key, i));
  let rcon = 1;
  for (let round = 1; round <= 10; round++) {
    const previous = (round - 1) * 16;
    // SubWord(RotWord(w3)) in four lanes: bytes 13, 14, 15, 12 of the previous key.
    for (let lane = 0; lane < 4; lane++) {
      mem.writeU8(context, STATE + lane, mem.readU8(context, previous + 12 + ((lane + 1) & 3)));
    }
    aesSubstitute(context + PLANES, context + STATE, context + SHIFTED, 4, 0);
    mem.writeU8(context, SHIFTED, mem.readU8(context, SHIFTED) ^ rcon);
    for (let i = 0; i < 16; i++) {
      const temp = i < 4 ? mem.readU8(context, SHIFTED + i) : mem.readU8(context, round * 16 + i - 4);
      mem.writeU8(context, round * 16 + i, mem.readU8(context, previous + i) ^ temp);
    }
    rcon = xtime(rcon);
  }
  for (let i = 0; i < 80; i++) mem.writeU8(context, STATE + i, 0);
}
abi.c(aes128ExpandKeyRaw);

function aesEncryptBlock(context: ptr, input: ptr, output: ptr): void {
  const state = context + STATE;
  const shifted = context + SHIFTED;
  for (let i = 0; i < 16; i++) mem.writeU8(state, i, mem.readU8(input, i) ^ mem.readU8(context, i));
  for (let round = 1; round < 10; round++) {
    aesSubstitute(context + PLANES, state, shifted, 16, 1);
    for (let column = 0; column < 4; column++) {
      const p = column * 4;
      const a = mem.readU8(shifted, p); const b = mem.readU8(shifted, p + 1);
      const c = mem.readU8(shifted, p + 2); const d = mem.readU8(shifted, p + 3);
      const total = a ^ b ^ c ^ d;
      const key = round * 16 + p;
      mem.writeU8(state, p, a ^ total ^ xtime(a ^ b) ^ mem.readU8(context, key));
      mem.writeU8(state, p + 1, b ^ total ^ xtime(b ^ c) ^ mem.readU8(context, key + 1));
      mem.writeU8(state, p + 2, c ^ total ^ xtime(c ^ d) ^ mem.readU8(context, key + 2));
      mem.writeU8(state, p + 3, d ^ total ^ xtime(d ^ a) ^ mem.readU8(context, key + 3));
    }
  }
  aesSubstitute(context + PLANES, state, shifted, 16, 1);
  for (let i = 0; i < 16; i++) mem.writeU8(output, i, mem.readU8(shifted, i) ^ mem.readU8(context, 160 + i));
}

/** One AES-128 block, `input` and `output` may alias. */
export function aes128EncryptRaw(context: ptr, input: ptr, output: ptr): void {
  aesEncryptBlock(context, input, output);
}
abi.c(aes128EncryptRaw);

/** In-place CTR with a big-endian 32-bit counter at counter[12..16], advanced and written back. */
export function aes128CtrRaw(context: ptr, counter: ptr, data: ptr, length: i32): void {
  const stream = context + KEYSTREAM;
  const blocks = (length + 15) >>> 4;
  for (let block = 0; block < blocks; block++) {
    aesEncryptBlock(context, counter, stream);
    const offset = block * 16;
    const left = length - offset;
    // A partial last block uses `left` bytes of keystream (public length).
    const count = left < 16 ? left : 16;
    for (let i = 0; i < count; i++) {
      mem.writeU8(data, offset + i, mem.readU8(data, offset + i) ^ mem.readU8(stream, i));
    }
    storeBigEndian(counter, 12, (loadBigEndian(counter, 12) + 1) & WORD);
  }
  for (let i = 0; i < 16; i++) mem.writeU8(stream, i, 0);
}
abi.c(aes128CtrRaw);

// ---- GHASH -------------------------------------------------------------------

/** acc <- acc · H in GF(2^128) (NIST SP 800-38D, algorithm 1), bit by bit with masks. */
function ghashMultiplyRaw(acc: ptr, h: ptr): void {
  let z0 = 0; let z1 = 0; let z2 = 0; let z3 = 0;
  let v0 = loadBigEndian(h, 0) & WORD; let v1 = loadBigEndian(h, 4) & WORD;
  let v2 = loadBigEndian(h, 8) & WORD; let v3 = loadBigEndian(h, 12) & WORD;
  for (let word = 0; word < 4; word++) {
    const x = loadBigEndian(acc, word * 4) & WORD;
    for (let bit = 0; bit < 32; bit++) {
      const mask = (0 - ((x >>> (31 - bit)) & 1)) & WORD;
      z0 = z0 ^ (v0 & mask); z1 = z1 ^ (v1 & mask); z2 = z2 ^ (v2 & mask); z3 = z3 ^ (v3 & mask);
      const reduce = (0 - (v3 & 1)) & WORD;
      v3 = ((v3 >>> 1) | ((v2 & 1) << 31)) & WORD;
      v2 = ((v2 >>> 1) | ((v1 & 1) << 31)) & WORD;
      v1 = ((v1 >>> 1) | ((v0 & 1) << 31)) & WORD;
      v0 = (v0 >>> 1) ^ (3774873600 & reduce);
    }
  }
  storeBigEndian(acc, 0, z0); storeBigEndian(acc, 4, z1);
  storeBigEndian(acc, 8, z2); storeBigEndian(acc, 12, z3);
}

/** acc <- (acc ^ X_i) · H per 16-byte block of `data`; the last partial block is zero-padded. */
export function ghashRaw(h: ptr, acc: ptr, data: ptr, length: i32): void {
  const blocks = (length + 15) >>> 4;
  for (let block = 0; block < blocks; block++) {
    const offset = block * 16;
    const left = length - offset;
    const count = left < 16 ? left : 16;
    for (let i = 0; i < count; i++) mem.writeU8(acc, i, mem.readU8(acc, i) ^ mem.readU8(data, offset + i));
    ghashMultiplyRaw(acc, h);
  }
}
abi.c(ghashRaw);
