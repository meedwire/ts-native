/**
 * SHA-1 (FIPS 180-4), SHA-384/SHA-512 (FIPS 180-4) and MD5 (RFC 1321) for
 * native:crypto's Hash and Hmac, in 32-bit arithmetic: words stay in
 * [0, 2^32) with `>>> 0`, a 64-bit word is a (high, low) pair. Incremental
 * (`update` borrows the input, `digest` returns owned Bytes). Checked against
 * Node's createHash on the padding edges (55/56/64/111/112 bytes).
 */
import { Bytes } from "../../tls/runtime/core/bytes";

function __ntsc_crypto_rotl(value: number, count: number): number {
  return ((value << count) | (value >>> (32 - count))) >>> 0;
}

function __ntsc_crypto_add32(a: number, b: number): number {
  return (a + b) >>> 0;
}

/** Message blocks with the Merkle–Damgård padding; `bigEndianLength` false for MD5. */
class __ntsc_crypto_BlockBuffer {
  block: number[];
  used: number;
  total: number;
  constructor(size: number) {
    this.block = [];
    for (let i = 0; i < size; i++) this.block.push(0);
    this.used = 0;
    this.total = 0;
  }
}

export class __ntsc_crypto_Sha1 {
  h: number[];
  buffer: __ntsc_crypto_BlockBuffer;
  w: number[];
  constructor() {
    this.h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
    this.buffer = new __ntsc_crypto_BlockBuffer(64);
    this.w = [];
    for (let i = 0; i < 80; i++) this.w.push(0);
  }
  private compress(block: number[]): void {
    const w = this.w;
    for (let i = 0; i < 16; i++) {
      w[i] = ((block[i * 4] << 24) | (block[i * 4 + 1] << 16) | (block[i * 4 + 2] << 8) | block[i * 4 + 3]) >>> 0;
    }
    for (let i = 16; i < 80; i++) w[i] = __ntsc_crypto_rotl((w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]) >>> 0, 1);
    let a = this.h[0], b = this.h[1], c = this.h[2], d = this.h[3], e = this.h[4];
    for (let i = 0; i < 80; i++) {
      let f = 0;
      let k = 0;
      if (i < 20) { f = ((b & c) | (~b & d)) >>> 0; k = 0x5a827999; }
      else if (i < 40) { f = (b ^ c ^ d) >>> 0; k = 0x6ed9eba1; }
      else if (i < 60) { f = ((b & c) | (b & d) | (c & d)) >>> 0; k = 0x8f1bbcdc; }
      else { f = (b ^ c ^ d) >>> 0; k = 0xca62c1d6; }
      const t = __ntsc_crypto_add32(__ntsc_crypto_add32(__ntsc_crypto_add32(__ntsc_crypto_rotl(a, 5), f), __ntsc_crypto_add32(e, k)), w[i]);
      e = d; d = c; c = __ntsc_crypto_rotl(b, 30); b = a; a = t;
    }
    this.h[0] = __ntsc_crypto_add32(this.h[0], a); this.h[1] = __ntsc_crypto_add32(this.h[1], b); this.h[2] = __ntsc_crypto_add32(this.h[2], c);
    this.h[3] = __ntsc_crypto_add32(this.h[3], d); this.h[4] = __ntsc_crypto_add32(this.h[4], e);
  }
  update(data: Bytes): void { __ntsc_crypto_feed(this.buffer, data, (block: number[]): void => { this.compress(block); }); }
  digest(): Bytes {
    __ntsc_crypto_finish(this.buffer, true, 8, (block: number[]): void => { this.compress(block); });
    return __ntsc_crypto_wordsBigEndian(this.h, 20);
  }
}

export class __ntsc_crypto_Md5 {
  h: number[];
  buffer: __ntsc_crypto_BlockBuffer;
  constructor() {
    this.h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
    this.buffer = new __ntsc_crypto_BlockBuffer(64);
  }
  private compress(block: number[]): void {
    const m: number[] = [];
    for (let i = 0; i < 16; i++) {
      m.push(((block[i * 4 + 3] << 24) | (block[i * 4 + 2] << 16) | (block[i * 4 + 1] << 8) | block[i * 4]) >>> 0);
    }
    let a = this.h[0], b = this.h[1], c = this.h[2], d = this.h[3];
    for (let i = 0; i < 64; i++) {
      let f = 0;
      let g = 0;
      if (i < 16) { f = ((b & c) | (~b & d)) >>> 0; g = i; }
      else if (i < 32) { f = ((d & b) | (~d & c)) >>> 0; g = (5 * i + 1) % 16; }
      else if (i < 48) { f = (b ^ c ^ d) >>> 0; g = (3 * i + 5) % 16; }
      else { f = (c ^ (b | ~d)) >>> 0; g = (7 * i) % 16; }
      const t = d;
      d = c;
      c = b;
      b = __ntsc_crypto_add32(b, __ntsc_crypto_rotl(__ntsc_crypto_add32(__ntsc_crypto_add32(a, f), __ntsc_crypto_add32(__ntsc_crypto_MD5_K[i], m[g])), __ntsc_crypto_MD5_S[i]));
      a = t;
    }
    this.h[0] = __ntsc_crypto_add32(this.h[0], a); this.h[1] = __ntsc_crypto_add32(this.h[1], b);
    this.h[2] = __ntsc_crypto_add32(this.h[2], c); this.h[3] = __ntsc_crypto_add32(this.h[3], d);
  }
  update(data: Bytes): void { __ntsc_crypto_feed(this.buffer, data, (block: number[]): void => { this.compress(block); }); }
  digest(): Bytes {
    __ntsc_crypto_finish(this.buffer, false, 8, (block: number[]): void => { this.compress(block); });
    const out = new Bytes(16);
    for (let i = 0; i < 4; i++) {
      out.push(this.h[i] & 255); out.push((this.h[i] >>> 8) & 255);
      out.push((this.h[i] >>> 16) & 255); out.push((this.h[i] >>> 24) & 255);
    }
    return out;
  }
}

const __ntsc_crypto_MD5_S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
/** RFC 1321's T[i] = floor(2^32 * |sin(i + 1)|). */
const __ntsc_crypto_MD5_K = [
  0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
  0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
  0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
  0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
  0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
  0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
  0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
  0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391
];

/** SHA-512 (or SHA-384 with its initial values and a 48-byte digest), words as (high, low) pairs. */
export class __ntsc_crypto_Sha512 {
  hi: number[];
  lo: number[];
  outLength: number;
  buffer: __ntsc_crypto_BlockBuffer;
  wh: number[];
  wl: number[];
  constructor(variant: 384 | 512) {
    const iv = variant === 384 ? __ntsc_crypto_SHA384_IV : __ntsc_crypto_SHA512_IV;
    this.hi = [];
    this.lo = [];
    for (let i = 0; i < 8; i++) { this.hi.push(iv[i * 2]); this.lo.push(iv[i * 2 + 1]); }
    this.outLength = variant === 384 ? 48 : 64;
    this.buffer = new __ntsc_crypto_BlockBuffer(128);
    this.wh = [];
    this.wl = [];
    for (let i = 0; i < 80; i++) { this.wh.push(0); this.wl.push(0); }
  }
  private compress(block: number[]): void {
    const wh = this.wh;
    const wl = this.wl;
    for (let i = 0; i < 16; i++) {
      wh[i] = ((block[i * 8] << 24) | (block[i * 8 + 1] << 16) | (block[i * 8 + 2] << 8) | block[i * 8 + 3]) >>> 0;
      wl[i] = ((block[i * 8 + 4] << 24) | (block[i * 8 + 5] << 16) | (block[i * 8 + 6] << 8) | block[i * 8 + 7]) >>> 0;
    }
    for (let i = 16; i < 80; i++) {
      // sigma0(w[i-15]) = rotr1 ^ rotr8 ^ shr7; sigma1(w[i-2]) = rotr19 ^ rotr61 ^ shr6
      const h15 = wh[i - 15], l15 = wl[i - 15], h2 = wh[i - 2], l2 = wl[i - 2];
      const s0h = (__ntsc_crypto_rotrHi(h15, l15, 1) ^ __ntsc_crypto_rotrHi(h15, l15, 8) ^ (h15 >>> 7)) >>> 0;
      const s0l = (__ntsc_crypto_rotrLo(h15, l15, 1) ^ __ntsc_crypto_rotrLo(h15, l15, 8) ^ (((l15 >>> 7) | (h15 << 25)) >>> 0)) >>> 0;
      const s1h = (__ntsc_crypto_rotrHi(h2, l2, 19) ^ __ntsc_crypto_rotrHi(h2, l2, 61) ^ (h2 >>> 6)) >>> 0;
      const s1l = (__ntsc_crypto_rotrLo(h2, l2, 19) ^ __ntsc_crypto_rotrLo(h2, l2, 61) ^ (((l2 >>> 6) | (h2 << 26)) >>> 0)) >>> 0;
      const sum = __ntsc_crypto_add64([s1h, s1l], [wh[i - 7], wl[i - 7]], [s0h, s0l], [wh[i - 16], wl[i - 16]]);
      wh[i] = sum[0]; wl[i] = sum[1];
    }
    let ah = this.hi[0], al = this.lo[0], bh = this.hi[1], bl = this.lo[1], ch = this.hi[2], cl = this.lo[2];
    let dh = this.hi[3], dl = this.lo[3], eh = this.hi[4], el = this.lo[4], fh = this.hi[5], fl = this.lo[5];
    let gh = this.hi[6], gl = this.lo[6], hh = this.hi[7], hl = this.lo[7];
    for (let i = 0; i < 80; i++) {
      // Sigma1(e) = rotr14 ^ rotr18 ^ rotr41; Ch(e,f,g); Sigma0(a) = rotr28 ^ rotr34 ^ rotr39; Maj(a,b,c)
      const S1h = (__ntsc_crypto_rotrHi(eh, el, 14) ^ __ntsc_crypto_rotrHi(eh, el, 18) ^ __ntsc_crypto_rotrHi(eh, el, 41)) >>> 0;
      const S1l = (__ntsc_crypto_rotrLo(eh, el, 14) ^ __ntsc_crypto_rotrLo(eh, el, 18) ^ __ntsc_crypto_rotrLo(eh, el, 41)) >>> 0;
      const chh = ((eh & fh) ^ (~eh & gh)) >>> 0;
      const chl = ((el & fl) ^ (~el & gl)) >>> 0;
      const t1 = __ntsc_crypto_add64([hh, hl], [S1h, S1l], [chh, chl], [__ntsc_crypto_SHA512_K[i * 2], __ntsc_crypto_SHA512_K[i * 2 + 1]], [wh[i], wl[i]]);
      const S0h = (__ntsc_crypto_rotrHi(ah, al, 28) ^ __ntsc_crypto_rotrHi(ah, al, 34) ^ __ntsc_crypto_rotrHi(ah, al, 39)) >>> 0;
      const S0l = (__ntsc_crypto_rotrLo(ah, al, 28) ^ __ntsc_crypto_rotrLo(ah, al, 34) ^ __ntsc_crypto_rotrLo(ah, al, 39)) >>> 0;
      const majh = ((ah & bh) ^ (ah & ch) ^ (bh & ch)) >>> 0;
      const majl = ((al & bl) ^ (al & cl) ^ (bl & cl)) >>> 0;
      const t2 = __ntsc_crypto_add64([S0h, S0l], [majh, majl]);
      hh = gh; hl = gl; gh = fh; gl = fl; fh = eh; fl = el;
      const ne = __ntsc_crypto_add64([dh, dl], t1);
      eh = ne[0]; el = ne[1];
      dh = ch; dl = cl; ch = bh; cl = bl; bh = ah; bl = al;
      const na = __ntsc_crypto_add64(t1, t2);
      ah = na[0]; al = na[1];
    }
    const state = [[ah, al], [bh, bl], [ch, cl], [dh, dl], [eh, el], [fh, fl], [gh, gl], [hh, hl]];
    for (let i = 0; i < 8; i++) {
      const sum = __ntsc_crypto_add64([this.hi[i], this.lo[i]], state[i]);
      this.hi[i] = sum[0]; this.lo[i] = sum[1];
    }
  }
  update(data: Bytes): void { __ntsc_crypto_feed(this.buffer, data, (block: number[]): void => { this.compress(block); }); }
  digest(): Bytes {
    __ntsc_crypto_finish(this.buffer, true, 16, (block: number[]): void => { this.compress(block); });
    const words: number[] = [];
    for (let i = 0; i < 8; i++) { words.push(this.hi[i]); words.push(this.lo[i]); }
    return __ntsc_crypto_wordsBigEndian(words, this.outLength);
  }
}

/** High word of a 64-bit right rotation by `count` (0 < count < 64). */
function __ntsc_crypto_rotrHi(hi: number, lo: number, count: number): number {
  if (count < 32) return ((hi >>> count) | (lo << (32 - count))) >>> 0;
  const c = count - 32;
  return c === 0 ? lo : ((lo >>> c) | (hi << (32 - c))) >>> 0;
}
function __ntsc_crypto_rotrLo(hi: number, lo: number, count: number): number {
  if (count < 32) return ((lo >>> count) | (hi << (32 - count))) >>> 0;
  const c = count - 32;
  return c === 0 ? hi : ((hi >>> c) | (lo << (32 - c))) >>> 0;
}
/** Sum mod 2^64 of (high, low) pairs. */
function __ntsc_crypto_add64(...terms: number[][]): number[] {
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < terms.length; i++) {
    lo += terms[i][1];
    hi += terms[i][0];
  }
  const carry = Math.floor(lo / 4294967296);
  return [((hi + carry) % 4294967296) >>> 0, lo >>> 0];
}

function __ntsc_crypto_feed(buffer: __ntsc_crypto_BlockBuffer, data: Bytes, compress: (block: number[]) => void): void {
  const size = buffer.block.length;
  buffer.total += data.length;
  let offset = 0;
  while (offset < data.length) {
    const take = Math.min(size - buffer.used, data.length - offset);
    for (let i = 0; i < take; i++) buffer.block[buffer.used + i] = data.at(offset + i);
    buffer.used += take;
    offset += take;
    if (buffer.used === size) {
      compress(buffer.block);
      buffer.used = 0;
    }
  }
}

/** The padding: 0x80, zeros, then the bit length in `lengthBytes` bytes (big- or little-endian). */
function __ntsc_crypto_finish(buffer: __ntsc_crypto_BlockBuffer, bigEndian: boolean, lengthBytes: number, compress: (block: number[]) => void): void {
  const size = buffer.block.length;
  const bits = buffer.total * 8;
  const padLength = ((buffer.used + 1 + lengthBytes <= size) ? size : 2 * size) - buffer.used;
  const bytes: number[] = [];
  for (let i = 0; i < padLength; i++) bytes.push(0);
  bytes[0] = 0x80;
  // The bit length as up to 53 bits: low word and the bits above it.
  const low = bits % 4294967296;
  const high = Math.floor(bits / 4294967296);
  const end = padLength;
  for (let i = 0; i < 4; i++) {
    const lowByte = Math.floor(low / Math.pow(2, 8 * i)) % 256;
    const highByte = Math.floor(high / Math.pow(2, 8 * i)) % 256;
    if (bigEndian) { bytes[end - 1 - i] = lowByte; bytes[end - 5 - i] = highByte; }
    else { bytes[end - lengthBytes + i] = lowByte; bytes[end - lengthBytes + 4 + i] = highByte; }
  }
  const pad = new Bytes(padLength);
  for (let i = 0; i < padLength; i++) pad.push(bytes[i]);
  try { __ntsc_crypto_feed(buffer, pad, compress); }
  finally { pad.close(); }
}

/** The first `length` bytes of the words, big-endian. */
function __ntsc_crypto_wordsBigEndian(words: number[], length: number): Bytes {
  const out = new Bytes(length);
  for (let i = 0; i < words.length && out.length < length; i++) {
    out.push((words[i] >>> 24) & 255); out.push((words[i] >>> 16) & 255);
    out.push((words[i] >>> 8) & 255); out.push(words[i] & 255);
  }
  return out;
}

const __ntsc_crypto_SHA512_IV = [0x6a09e667, 0xf3bcc908, 0xbb67ae85, 0x84caa73b, 0x3c6ef372, 0xfe94f82b, 0xa54ff53a, 0x5f1d36f1,
  0x510e527f, 0xade682d1, 0x9b05688c, 0x2b3e6c1f, 0x1f83d9ab, 0xfb41bd6b, 0x5be0cd19, 0x137e2179];
const __ntsc_crypto_SHA384_IV = [0xcbbb9d5d, 0xc1059ed8, 0x629a292a, 0x367cd507, 0x9159015a, 0x3070dd17, 0x152fecd8, 0xf70e5939,
  0x67332667, 0xffc00b31, 0x8eb44a87, 0x68581511, 0xdb0c2e0d, 0x64f98fa7, 0x47b5481d, 0xbefa4fa4];
const __ntsc_crypto_SHA512_K = [
  0x428a2f98, 0xd728ae22, 0x71374491, 0x23ef65cd, 0xb5c0fbcf, 0xec4d3b2f, 0xe9b5dba5, 0x8189dbbc, 0x3956c25b, 0xf348b538,
  0x59f111f1, 0xb605d019, 0x923f82a4, 0xaf194f9b, 0xab1c5ed5, 0xda6d8118, 0xd807aa98, 0xa3030242, 0x12835b01, 0x45706fbe,
  0x243185be, 0x4ee4b28c, 0x550c7dc3, 0xd5ffb4e2, 0x72be5d74, 0xf27b896f, 0x80deb1fe, 0x3b1696b1, 0x9bdc06a7, 0x25c71235,
  0xc19bf174, 0xcf692694, 0xe49b69c1, 0x9ef14ad2, 0xefbe4786, 0x384f25e3, 0x0fc19dc6, 0x8b8cd5b5, 0x240ca1cc, 0x77ac9c65,
  0x2de92c6f, 0x592b0275, 0x4a7484aa, 0x6ea6e483, 0x5cb0a9dc, 0xbd41fbd4, 0x76f988da, 0x831153b5, 0x983e5152, 0xee66dfab,
  0xa831c66d, 0x2db43210, 0xb00327c8, 0x98fb213f, 0xbf597fc7, 0xbeef0ee4, 0xc6e00bf3, 0x3da88fc2, 0xd5a79147, 0x930aa725,
  0x06ca6351, 0xe003826f, 0x14292967, 0x0a0e6e70, 0x27b70a85, 0x46d22ffc, 0x2e1b2138, 0x5c26c926, 0x4d2c6dfc, 0x5ac42aed,
  0x53380d13, 0x9d95b3df, 0x650a7354, 0x8baf63de, 0x766a0abb, 0x3c77b2a8, 0x81c2c92e, 0x47edaee6, 0x92722c85, 0x1482353b,
  0xa2bfe8a1, 0x4cf10364, 0xa81a664b, 0xbc423001, 0xc24b8b70, 0xd0f89791, 0xc76c51a3, 0x0654be30, 0xd192e819, 0xd6ef5218,
  0xd6990624, 0x5565a910, 0xf40e3585, 0x5771202a, 0x106aa070, 0x32bbd1b8, 0x19a4c116, 0xb8d2d0c8, 0x1e376c08, 0x5141ab53,
  0x2748774c, 0xdf8eeb99, 0x34b0bcb5, 0xe19b48a8, 0x391c0cb3, 0xc5c95a63, 0x4ed8aa4a, 0xe3418acb, 0x5b9cca4f, 0x7763e373,
  0x682e6ff3, 0xd6b2b8a3, 0x748f82ee, 0x5defb2fc, 0x78a5636f, 0x43172f60, 0x84c87814, 0xa1f0ab72, 0x8cc70208, 0x1a6439ec,
  0x90befffa, 0x23631e28, 0xa4506ceb, 0xde82bde9, 0xbef9a3f7, 0xb2c67915, 0xc67178f2, 0xe372532b, 0xca273ece, 0xea26619c,
  0xd186b8c7, 0x21c0c207, 0xeada7dd6, 0xcde0eb1e, 0xf57d4f7f, 0xee6ed178, 0x06f067aa, 0x72176fba, 0x0a637dc5, 0xa2c898a6,
  0x113f9804, 0xbef90dae, 0x1b710b35, 0x131c471b, 0x28db77f5, 0x23047d84, 0x32caab7b, 0x40c72493, 0x3c9ebe0a, 0x15c9bebc,
  0x431d67c4, 0x9c100d4c, 0x4cc5d4be, 0xcb3e42b6, 0x597f299c, 0xfc657e2a, 0x5fcb6fab, 0x3ad6faec, 0x6c44198c, 0x4a475817,
];
