/**
 * ECDSA P-256/SHA-256: verification over a strictly encoded X.509 SPKI, and deterministic (RFC 6979) signing.
 *
 * Signing security (see tls/README.md): the nonce k is HMAC-DRBG derived from (d, H(m)), never random, never reused for
 * a different message. The scalar multiplication is a Montgomery ladder over a fixed 257-bit scalar (k+n or k+2n), so the
 * sequence of point operations and the bit swaps (mask, no branch) do not depend on the secret bits. The FIELD arithmetic
 * below is NOT constant time (data-dependent final subtraction and early-exit compare): only a statement about the
 * operation sequence is made, not about cycle counts.
 */
import { Bytes } from "../bytes";
import { copyBytes, hmacSha256, sha256, wipe } from "./crypto";

const LIMBS = 16;
const BASE = 65536;
const EC_OID = [42, 134, 72, 206, 61, 2, 1];
const P256_OID = [42, 134, 72, 206, 61, 3, 1, 7];
const FIELD_HEX = "ffffffff00000001000000000000000000000000ffffffffffffffffffffffff";
const ORDER_HEX = "ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551";
const CURVE_B_HEX = "5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b";
const GENERATOR_X_HEX = "6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296";
const GENERATOR_Y_HEX = "4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5";

type Limbs = number[];
type Modulus = { digits: Limbs; inverse: number; radixSquared: Limbs; one: Limbs };
type Point = { x: Limbs; y: Limbs; z: Limbs };
type Span = { content: number; end: number };
type Signature = { r: Limbs; s: Limbs };

function empty(): Limbs {
  const result: number[] = [];
  for (let i = 0; i < LIMBS; i++) result.push(0);
  return result;
}

function fromHex(hex: string): Limbs {
  const result = empty();
  if (hex.byteLength !== 64) throw new Error("P256_CONSTANT");
  for (let i = 0; i < LIMBS; i++) {
    const start = 60 - i * 4;
    let word = 0;
    for (let j = 0; j < 4; j++) {
      const code = hex.byteAt(start + j);
      const digit = code >= 48 && code <= 57 ? code - 48 : code >= 97 && code <= 102 ? code - 87 : -1;
      if (digit < 0) throw new Error("P256_CONSTANT");
      word = word * 16 + digit;
    }
    result[i] = word;
  }
  return result;
}

function compare(left: Limbs, right: Limbs): number {
  for (let i = LIMBS - 1; i >= 0; i--) {
    if (left[i] < right[i]) return -1;
    if (left[i] > right[i]) return 1;
  }
  return 0;
}

function isZero(value: Limbs): boolean {
  for (let i = 0; i < LIMBS; i++) if (value[i] !== 0) return false;
  return true;
}

function subtractRaw(value: Limbs, modulus: Limbs): void {
  let borrow = 0;
  for (let i = 0; i < LIMBS; i++) {
    const difference = value[i] - modulus[i] - borrow;
    borrow = difference < 0 ? 1 : 0;
    value[i] = difference + borrow * BASE;
  }
}

function doubleMod(value: Limbs, modulus: Limbs): void {
  let carry = 0;
  for (let i = 0; i < LIMBS; i++) {
    const word = value[i] * 2 + carry;
    value[i] = word & 65535;
    carry = word >>> 16;
  }
  if (carry !== 0 || compare(value, modulus) >= 0) subtractRaw(value, modulus);
}

function createModulus(hex: string): Modulus {
  const digits = fromHex(hex);
  let inverse = 1;
  for (let i = 0; i < 4; i++) {
    inverse = (inverse * (2 - digits[0] * inverse)) % BASE;
    if (inverse < 0) inverse += BASE;
  }
  inverse = (BASE - inverse) % BASE;
  const radixSquared = empty(); radixSquared[0] = 1;
  for (let i = 0; i < 512; i++) doubleMod(radixSquared, digits);
  const one = empty(); one[0] = 1;
  return { digits, inverse, radixSquared, one };
}

/** CIOS Montgomery product: each inner word is in [0, 2^32-1], so 16-bit splits are exact. */
function multiply(left: Limbs, right: Limbs, modulus: Modulus): Limbs {
  const work: number[] = [];
  for (let i = 0; i < LIMBS + 2; i++) work.push(0);
  for (let i = 0; i < LIMBS; i++) {
    let carry = 0;
    for (let j = 0; j < LIMBS; j++) {
      const word = work[j] + left[j] * right[i] + carry;
      work[j] = word & 65535;
      carry = word >>> 16;
    }
    let top = work[LIMBS] + carry;
    work[LIMBS] = top & 65535;
    work[LIMBS + 1] += top >>> 16;
    const factor = (work[0] * modulus.inverse) & 65535;
    carry = 0;
    for (let j = 0; j < LIMBS; j++) {
      const word = work[j] + factor * modulus.digits[j] + carry;
      work[j] = word & 65535;
      carry = word >>> 16;
    }
    top = work[LIMBS] + carry;
    work[LIMBS] = top & 65535;
    work[LIMBS + 1] += top >>> 16;
    for (let j = 0; j <= LIMBS; j++) work[j] = work[j + 1];
    work[LIMBS + 1] = 0;
  }
  const result = empty();
  for (let i = 0; i < LIMBS; i++) result[i] = work[i];
  if (work[LIMBS] !== 0 || compare(result, modulus.digits) >= 0) subtractRaw(result, modulus.digits);
  return result;
}

function add(left: Limbs, right: Limbs, modulus: Modulus): Limbs {
  const result = empty(); let carry = 0;
  for (let i = 0; i < LIMBS; i++) {
    const word = left[i] + right[i] + carry;
    result[i] = word & 65535;
    carry = word >>> 16;
  }
  if (carry !== 0 || compare(result, modulus.digits) >= 0) subtractRaw(result, modulus.digits);
  return result;
}

function subtract(left: Limbs, right: Limbs, modulus: Modulus): Limbs {
  const result = empty(); let borrow = 0;
  for (let i = 0; i < LIMBS; i++) {
    const word = left[i] - right[i] - borrow;
    borrow = word < 0 ? 1 : 0;
    result[i] = word + borrow * BASE;
  }
  if (borrow !== 0) {
    let carry = 0;
    for (let i = 0; i < LIMBS; i++) {
      const word = result[i] + modulus.digits[i] + carry;
      result[i] = word % BASE;
      carry = Math.floor(word / BASE);
    }
  }
  return result;
}

function scaled(value: Limbs, factor: number, modulus: Modulus): Limbs {
  const twice = add(value, value, modulus);
  if (factor === 2) return twice;
  if (factor === 3) return add(twice, value, modulus);
  const fourth = add(twice, twice, modulus);
  if (factor === 4) return fourth;
  if (factor === 8) return add(fourth, fourth, modulus);
  throw new Error("P256_SCALE");
}

function toMontgomery(value: Limbs, modulus: Modulus): Limbs {
  return multiply(value, modulus.radixSquared, modulus);
}

function bit(value: Limbs, position: number): number {
  return (value[Math.floor(position / 16)] >>> (position % 16)) & 1;
}

/** Fermat inversion; the exponent (p-2 or n-2) is public, so the multiply sequence is fixed even for a secret base. */
function invert(value: Limbs, modulus: Modulus): Limbs {
  const exponent = empty();
  for (let i = 0; i < LIMBS; i++) exponent[i] = modulus.digits[i];
  exponent[0] -= 2;
  let result = toMontgomery(modulus.one, modulus);
  for (let position = 255; position >= 0; position--) {
    result = multiply(result, result, modulus);
    if (bit(exponent, position) !== 0) result = multiply(result, value, modulus);
  }
  return result;
}

function infinity(): Point { return { x: empty(), y: empty(), z: empty() }; }
function affine(x: Limbs, y: Limbs, modulus: Modulus): Point {
  return { x: toMontgomery(x, modulus), y: toMontgomery(y, modulus), z: toMontgomery(modulus.one, modulus) };
}

function doublePoint(point: Point, modulus: Modulus): Point {
  if (isZero(point.z) || isZero(point.y)) return infinity();
  const delta = multiply(point.z, point.z, modulus);
  const gamma = multiply(point.y, point.y, modulus);
  const beta = multiply(point.x, gamma, modulus);
  const alpha = scaled(multiply(subtract(point.x, delta, modulus), add(point.x, delta, modulus), modulus), 3, modulus);
  const x = subtract(multiply(alpha, alpha, modulus), scaled(beta, 8, modulus), modulus);
  const yPlusZ = add(point.y, point.z, modulus);
  const z = subtract(subtract(multiply(yPlusZ, yPlusZ, modulus), gamma, modulus), delta, modulus);
  const y = subtract(multiply(alpha, subtract(scaled(beta, 4, modulus), x, modulus), modulus), scaled(multiply(gamma, gamma, modulus), 8, modulus), modulus);
  return { x, y, z };
}

function addPoints(left: Point, right: Point, modulus: Modulus): Point {
  if (isZero(left.z)) return right;
  if (isZero(right.z)) return left;
  const z1Squared = multiply(left.z, left.z, modulus);
  const z2Squared = multiply(right.z, right.z, modulus);
  const u1 = multiply(left.x, z2Squared, modulus);
  const u2 = multiply(right.x, z1Squared, modulus);
  const s1 = multiply(left.y, multiply(right.z, z2Squared, modulus), modulus);
  const s2 = multiply(right.y, multiply(left.z, z1Squared, modulus), modulus);
  const h = subtract(u2, u1, modulus);
  const r = subtract(s2, s1, modulus);
  if (isZero(h)) return isZero(r) ? doublePoint(left, modulus) : infinity();
  const hSquared = multiply(h, h, modulus);
  const hCubed = multiply(h, hSquared, modulus);
  const u1hSquared = multiply(u1, hSquared, modulus);
  const x = subtract(subtract(multiply(r, r, modulus), hCubed, modulus), scaled(u1hSquared, 2, modulus), modulus);
  const y = subtract(multiply(r, subtract(u1hSquared, x, modulus), modulus), multiply(s1, hCubed, modulus), modulus);
  const z = multiply(h, multiply(left.z, right.z, modulus), modulus);
  return { x, y, z };
}

function onCurve(point: Point, modulus: Modulus): boolean {
  const ySquared = multiply(point.y, point.y, modulus);
  const xSquared = multiply(point.x, point.x, modulus);
  const xCubed = multiply(xSquared, point.x, modulus);
  const threeX = scaled(point.x, 3, modulus);
  const curveB = toMontgomery(fromHex(CURVE_B_HEX), modulus);
  return compare(ySquared, add(subtract(xCubed, threeX, modulus), curveB, modulus)) === 0;
}

export function readDer(bytes: Bytes, start: number, limit: number, tag: number): Span {
  if (start < 0 || start + 2 > limit || bytes.at(start) !== tag) throw new Error("P256_DER");
  let length = bytes.at(start + 1);
  let content = start + 2;
  if (length >= 128) {
    const count = length & 127;
    if (count < 1 || count > 2 || content + count > limit || bytes.at(content) === 0) throw new Error("P256_DER");
    length = 0;
    for (let i = 0; i < count; i++) length = length * 256 + bytes.at(content + i);
    if (length < 128) throw new Error("P256_DER");
    content += count;
  }
  if (length > limit - content) throw new Error("P256_DER");
  return { content, end: content + length };
}

function oidEquals(bytes: Bytes, span: Span, expected: number[]): boolean {
  if (span.end - span.content !== expected.length) return false;
  for (let i = 0; i < expected.length; i++) if (bytes.at(span.content + i) !== expected[i]) return false;
  return true;
}

function fromBigEndian(bytes: Bytes, start: number, end: number): Limbs {
  const result = empty();
  for (let i = end - 1; i >= start; i--) {
    const index = end - 1 - i;
    result[Math.floor(index / 2)] += bytes.at(i) * (index % 2 === 0 ? 1 : 256);
  }
  return result;
}

function parsePublicKey(spki: Bytes, field: Modulus): Point {
  if (spki.data === 0 || spki.length > 128) throw new Error("P256_SPKI");
  const outer = readDer(spki, 0, spki.length, 48);
  if (outer.end !== spki.length) throw new Error("P256_SPKI");
  const algorithm = readDer(spki, outer.content, outer.end, 48);
  const oid = readDer(spki, algorithm.content, algorithm.end, 6);
  const curve = readDer(spki, oid.end, algorithm.end, 6);
  if (curve.end !== algorithm.end || !oidEquals(spki, oid, EC_OID) || !oidEquals(spki, curve, P256_OID)) throw new Error("P256_SPKI");
  const key = readDer(spki, algorithm.end, outer.end, 3);
  if (key.end !== outer.end || key.end - key.content !== 66 || spki.at(key.content) !== 0 || spki.at(key.content + 1) !== 4) {
    throw new Error("P256_SPKI");
  }
  const x = fromBigEndian(spki, key.content + 2, key.content + 34);
  const y = fromBigEndian(spki, key.content + 34, key.end);
  if (compare(x, field.digits) >= 0 || compare(y, field.digits) >= 0) throw new Error("P256_POINT_RANGE");
  const point = affine(x, y, field);
  if (!onCurve(point, field)) throw new Error("P256_POINT_CURVE");
  return point;
}

function parseInteger(bytes: Bytes, value: Span, modulus: Modulus): Limbs {
  const length = value.end - value.content;
  if (length < 1 || length > 33 || (bytes.at(value.content) & 128) !== 0 ||
    (length > 1 && bytes.at(value.content) === 0 && (bytes.at(value.content + 1) & 128) === 0)) throw new Error("P256_SIGNATURE_DER");
  const start = length === 33 ? value.content + 1 : value.content;
  if (length === 33 && (bytes.at(value.content) !== 0 || (bytes.at(start) & 128) === 0)) throw new Error("P256_SIGNATURE_DER");
  const integer = fromBigEndian(bytes, start, value.end);
  if (isZero(integer) || compare(integer, modulus.digits) >= 0) throw new Error("P256_SIGNATURE_RANGE");
  return integer;
}

function parseSignature(signature: Bytes, order: Modulus): Signature {
  if (signature.data === 0 || signature.length < 8 || signature.length > 72) throw new Error("P256_SIGNATURE_DER");
  const outer = readDer(signature, 0, signature.length, 48);
  if (outer.end !== signature.length) throw new Error("P256_SIGNATURE_DER");
  const rSpan = readDer(signature, outer.content, outer.end, 2);
  const sSpan = readDer(signature, rSpan.end, outer.end, 2);
  if (sSpan.end !== outer.end) throw new Error("P256_SIGNATURE_DER");
  return { r: parseInteger(signature, rSpan, order), s: parseInteger(signature, sSpan, order) };
}

/** Borrows all inputs. Malformed SPKI throws; malformed signatures return false. */
export function verifyEcdsaP256Sha256(spki: Bytes, message: Bytes, signature: Bytes): boolean {
  const field = createModulus(FIELD_HEX);
  const order = createModulus(ORDER_HEX);
  const publicKey = parsePublicKey(spki, field);
  let parsed: Signature;
  try { parsed = parseSignature(signature, order); }
  catch (error) { return false; }
  const digest = sha256(message);
  try {
    const hash = fromBigEndian(digest, 0, 32);
    if (compare(hash, order.digits) >= 0) subtractRaw(hash, order.digits);
    const inverse = invert(toMontgomery(parsed.s, order), order);
    const u1 = multiply(multiply(toMontgomery(hash, order), inverse, order), order.one, order);
    const u2 = multiply(multiply(toMontgomery(parsed.r, order), inverse, order), order.one, order);
    const generator = affine(fromHex(GENERATOR_X_HEX), fromHex(GENERATOR_Y_HEX), field);
    const generatorPlusKey = addPoints(generator, publicKey, field);
    let point = infinity();
    for (let position = 255; position >= 0; position--) {
      point = doublePoint(point, field);
      const generatorBit = bit(u1, position);
      const keyBit = bit(u2, position);
      if (generatorBit !== 0 && keyBit !== 0) point = addPoints(point, generatorPlusKey, field);
      else if (generatorBit !== 0) point = addPoints(point, generator, field);
      else if (keyBit !== 0) point = addPoints(point, publicKey, field);
    }
    if (isZero(point.z)) return false;
    const zInverse = invert(point.z, field);
    const x = multiply(point.x, multiply(zInverse, zInverse, field), field);
    const affineX = multiply(x, field.one, field);
    if (compare(affineX, order.digits) >= 0) subtractRaw(affineX, order.digits);
    return compare(affineX, parsed.r) === 0;
  } finally { wipe(digest); }
}


// --- signing ---------------------------------------------------------------------------------------------------------

const WIDE = LIMBS + 1;
const MAX_NONCE_ATTEMPTS = 64;
const SEC1_VERSION = 1;
const EC_PUBLIC_KEY_OID = [42, 134, 72, 206, 61, 2, 1];

function zeroLimbs(value: Limbs): void { for (let i = 0; i < value.length; i++) value[i] = 0; }

function limbsToBytes(value: Limbs): Bytes {
  const out = new Bytes(32, "erase");
  for (let j = 31; j >= 0; j--) out.push((value[j >>> 1] >>> (8 * (j & 1))) & 255);
  return out;
}

function widen(value: Limbs): Limbs {
  const out = empty();
  for (let i = 0; i < LIMBS; i++) out[i] = value[i];
  out.push(0);
  return out;
}

function addWide(left: Limbs, right: Limbs): Limbs {
  const out: Limbs = []; let carry = 0;
  for (let i = 0; i < WIDE; i++) {
    const word = left[i] + right[i] + carry;
    out.push(word & 65535);
    carry = word >>> 16;
  }
  return out;
}

/** The scalar plus n or 2n so that bit 256 is set (n is just below 2^256): a fixed length, no leading-zero leak. */
function fixedLengthScalar(scalar: Limbs, order: Modulus): Limbs {
  const n = widen(order.digits);
  const once = addWide(widen(scalar), n);
  const twice = addWide(once, n);
  const mask = -(once[LIMBS] & 1);
  const out: Limbs = [];
  for (let i = 0; i < WIDE; i++) out.push(twice[i] ^ ((once[i] ^ twice[i]) & mask));
  zeroLimbs(once); zeroLimbs(twice);
  return out;
}

function swapLimbs(a: Limbs, b: Limbs, mask: number): Limbs[] {
  const left: Limbs = []; const right: Limbs = [];
  for (let i = 0; i < LIMBS; i++) { const t = (a[i] ^ b[i]) & mask; left.push(a[i] ^ t); right.push(b[i] ^ t); }
  return [left, right];
}

/** Swaps the two points when `flag` is 1, with masks only (fresh arrays: the points may share storage). */
function swapPoints(a: Point, b: Point, flag: number): Point[] {
  const mask = -flag;
  const x = swapLimbs(a.x, b.x, mask); const y = swapLimbs(a.y, b.y, mask); const z = swapLimbs(a.z, b.z, mask);
  return [{ x: x[0], y: y[0], z: z[0] }, { x: x[1], y: y[1], z: z[1] }];
}

/** Montgomery ladder: one doubling and one addition per bit for a 257-bit scalar with the top bit set. */
function ladder(scalar: Limbs, base: Point, field: Modulus): Point {
  let r0 = base;
  let r1 = doublePoint(base, field);
  for (let position = LIMBS * 16 - 1; position >= 0; position--) {
    const flag = bit(scalar, position);
    const pair = swapPoints(r0, r1, flag);
    const sum = addPoints(pair[0], pair[1], field);
    const twice = doublePoint(pair[0], field);
    const back = swapPoints(twice, sum, flag);
    r0 = back[0]; r1 = back[1];
  }
  return r0;
}

function affineOf(point: Point, field: Modulus): Point {
  const inverse = invert(point.z, field);
  const square = multiply(inverse, inverse, field);
  return { x: multiply(point.x, square, field), y: multiply(point.y, multiply(square, inverse, field), field), z: toMontgomery(field.one, field) };
}

function generatorPoint(field: Modulus): Point { return affine(fromHex(GENERATOR_X_HEX), fromHex(GENERATOR_Y_HEX), field); }

function appendTagged(key: Bytes, v: Bytes, tag: number, x: Bytes | null, h: Bytes | null): Bytes {
  const input = new Bytes(129, "erase");
  try {
    input.append(v);
    if (tag >= 0) input.push(tag);
    if (x !== null && h !== null) { input.append(x); input.append(h); }
    return hmacSha256(key, input);
  } finally { wipe(input); }
}

/** RFC 6979 section 3.2 with HMAC-SHA-256 and qlen = hlen = 256: bits2octets(h1) is `reduced`. */
class Rfc6979 {
  private k: Bytes;
  private v: Bytes;
  private started: boolean;
  constructor(secret: Bytes, reduced: Bytes) {
    this.k = new Bytes(32, "erase"); this.v = new Bytes(32, "erase"); this.started = false;
    for (let i = 0; i < 32; i++) { this.k.push(0); this.v.push(1); }
    this.step(0, secret, reduced);
    this.step(1, secret, reduced);
  }
  private step(tag: number, x: Bytes | null, h: Bytes | null): void {
    const nextK = appendTagged(this.k, this.v, tag, x, h);
    wipe(this.k); this.k = nextK;
    const nextV = hmacSha256(this.k, this.v);
    wipe(this.v); this.v = nextV;
  }
  /** The next candidate in [1, n-1]; each call after the first is the RFC's retry step. */
  next(order: Modulus): Limbs {
    for (let tries = 0; tries < MAX_NONCE_ATTEMPTS; tries++) {
      if (this.started) this.step(0, null, null);
      this.started = true;
      const t = hmacSha256(this.k, this.v);
      wipe(this.v); this.v = t;
      const candidate = fromBigEndian(t, 0, 32);
      if (!isZero(candidate) && compare(candidate, order.digits) < 0) return candidate;
      zeroLimbs(candidate);
    }
    throw new Error("P256_NONCE");
  }
  close(): void { wipe(this.k); wipe(this.v); this.k.close(); this.v.close(); }
}

function derInteger(value: Limbs): number[] {
  const raw = limbsToBytes(value);
  const out: number[] = [];
  try {
    let start = 0;
    while (start < 31 && raw.at(start) === 0) start++;
    if ((raw.at(start) & 128) !== 0) out.push(0);
    for (let i = start; i < 32; i++) out.push(raw.at(i));
  } finally { raw.close(); }
  return out;
}

function derSignature(r: Limbs, s: Limbs): Bytes {
  const rBytes = derInteger(r); const sBytes = derInteger(s);
  const out = new Bytes(80);
  out.push(48); out.push(rBytes.length + sBytes.length + 4);
  out.push(2); out.push(rBytes.length); for (const b of rBytes) out.push(b);
  out.push(2); out.push(sBytes.length); for (const b of sBytes) out.push(b);
  return out;
}

/** The nonce (32 bytes) RFC 6979 gives for private scalar `secret` (32 bytes) and message digest `digest`. */
export function rfc6979NonceP256(secret: Bytes, digest: Bytes): Bytes {
  const order = createModulus(ORDER_HEX);
  const hash = fromBigEndian(digest, 0, 32);
  if (compare(hash, order.digits) >= 0) subtractRaw(hash, order.digits);
  const reduced = limbsToBytes(hash);
  const drbg = new Rfc6979(secret, reduced);
  const nonce = drbg.next(order);
  try { return limbsToBytes(nonce); }
  finally { zeroLimbs(nonce); zeroLimbs(hash); wipe(reduced); drbg.close(); }
}

/** A P-256 private scalar: owned, erased on close. Invariant: 1 <= d < n, checked on construction. */
export class EcP256PrivateKey {
  private secret: Bytes | null;

  /** `scalar`: 1 to 32 big-endian bytes (borrowed). Throws P256_PRIVATE_RANGE when d is not in [1, n-1]. */
  constructor(scalar: Bytes) {
    if (scalar.data === 0 || scalar.length < 1 || scalar.length > 32) throw new Error("P256_PRIVATE_RANGE");
    const padded = new Bytes(32, "erase");
    for (let i = scalar.length; i < 32; i++) padded.push(0);
    padded.append(scalar);
    const value = fromBigEndian(padded, 0, 32);
    const inRange = !isZero(value) && compare(value, createModulus(ORDER_HEX).digits) < 0;
    zeroLimbs(value);
    if (!inRange) { padded.close(); throw new Error("P256_PRIVATE_RANGE"); }
    this.secret = padded;
  }

  /** ECDSA with SHA-256 over `message`, DER encoded (SEQUENCE { r, s }, minimal integers). */
  sign(message: Bytes): Bytes {
    const secret = this.secret;
    if (secret === null) throw new Error("P256_KEY_CLOSED");
    const field = createModulus(FIELD_HEX);
    const order = createModulus(ORDER_HEX);
    const digest = sha256(message);
    const hash = fromBigEndian(digest, 0, 32);
    wipe(digest);
    if (compare(hash, order.digits) >= 0) subtractRaw(hash, order.digits);
    const reduced = limbsToBytes(hash);
    const drbg = new Rfc6979(secret, reduced);
    const d = fromBigEndian(secret, 0, 32);
    const generator = generatorPoint(field);
    try {
      for (let tries = 0; tries < MAX_NONCE_ATTEMPTS; tries++) {
        const k = drbg.next(order);
        let signature: Bytes | null = null;
        try { signature = this.finish(k, d, hash, generator, field, order); } finally { zeroLimbs(k); }
        if (signature !== null) return signature;
      }
      throw new Error("P256_NONCE");
    } finally { zeroLimbs(d); zeroLimbs(hash); wipe(reduced); drbg.close(); }
  }

  /** r = (kG).x mod n, s = k^-1 (e + r d) mod n; null when r or s is 0 (the RFC retries with the next nonce). */
  private finish(k: Limbs, d: Limbs, hash: Limbs, generator: Point, field: Modulus, order: Modulus): Bytes | null {
    const scalar = fixedLengthScalar(k, order);
    const point = ladder(scalar, generator, field);
    zeroLimbs(scalar);
    const x = multiply(affineOf(point, field).x, field.one, field);
    if (compare(x, order.digits) >= 0) subtractRaw(x, order.digits);
    if (isZero(x)) return null;
    const rM = toMontgomery(x, order);
    const kInverse = invert(toMontgomery(k, order), order);
    const sum = add(toMontgomery(hash, order), multiply(rM, toMontgomery(d, order), order), order);
    const sMontgomery = multiply(kInverse, sum, order);
    const s = multiply(sMontgomery, order.one, order);
    zeroLimbs(kInverse); zeroLimbs(sum); zeroLimbs(sMontgomery);
    if (isZero(s)) return null;
    return derSignature(x, s);
  }

  /** Whether this key's public point is the one in `spki` (the certificate's key): Node's "key values mismatch". */
  matchesSpki(spki: Bytes): boolean {
    const secret = this.secret;
    if (secret === null) throw new Error("P256_KEY_CLOSED");
    const field = createModulus(FIELD_HEX);
    const order = createModulus(ORDER_HEX);
    const claimed = parsePublicKey(spki, field);
    const d = fromBigEndian(secret, 0, 32);
    const scalar = fixedLengthScalar(d, order);
    const own = affineOf(ladder(scalar, generatorPoint(field), field), field);
    zeroLimbs(d); zeroLimbs(scalar);
    return compare(own.x, claimed.x) === 0 && compare(own.y, claimed.y) === 0;
  }

  close(): void {
    if (this.secret !== null) { wipe(this.secret); this.secret.close(); this.secret = null; }
  }
}

/** The 32-byte private scalar of a SEC1 ECPrivateKey or a PKCS#8 PrivateKeyInfo (borrowed DER), P-256 only. */
export function parseEcPrivateKeyDer(der: Bytes): Bytes {
  const outer = readDer(der, 0, der.length, 48);
  if (outer.end !== der.length) throw new Error("P256_KEY_DER");
  const first = readDer(der, outer.content, outer.end, 2);
  if (der.at(first.content) === 0 && first.end - first.content === 1) {
    // PKCS#8: AlgorithmIdentifier { id-ecPublicKey, namedCurve }, OCTET STRING { ECPrivateKey }.
    const algorithm = readDer(der, first.end, outer.end, 48);
    const oid = readDer(der, algorithm.content, algorithm.end, 6);
    if (!oidEquals(der, oid, EC_PUBLIC_KEY_OID)) throw new Error("P256_KEY_ALGORITHM");
    const named = readDer(der, oid.end, algorithm.end, 6);
    const octets = readDer(der, algorithm.end, outer.end, 4);
    if (octets.end !== outer.end) throw new Error("P256_KEY_DER");
    return parseEcPrivateKeyBody(der, octets.content, octets.end, named.content, named.end);
  }
  if (der.at(first.content) !== SEC1_VERSION || first.end - first.content !== 1) throw new Error("P256_KEY_DER");
  return parseEcPrivateKeyBody(der, 0, der.length, -1, -1);
}

function parseEcPrivateKeyBody(der: Bytes, start: number, end: number, curve: number, curveEnd: number): Bytes {
  const body = readDer(der, start, end, 48);
  if (body.end !== end) throw new Error("P256_KEY_DER");
  const version = readDer(der, body.content, body.end, 2);
  if (version.end - version.content !== 1 || der.at(version.content) !== SEC1_VERSION) throw new Error("P256_KEY_DER");
  const scalar = readDer(der, version.end, body.end, 4);
  let at = scalar.end;
  if (at < body.end && der.at(at) === 0xa0) {
    const parameters = readDer(der, at, body.end, 0xa0);
    const named = readDer(der, parameters.content, parameters.end, 6);
    curve = named.content; curveEnd = named.end;
    at = parameters.end;
  }
  if (curve < 0) throw new Error("P256_CURVE_UNSUPPORTED");
  if (!oidEquals(der, { content: curve, end: curveEnd }, P256_OID)) throw new Error("P256_CURVE_UNSUPPORTED");
  if (scalar.end - scalar.content < 1 || scalar.end - scalar.content > 32) throw new Error("P256_KEY_DER");
  return copyBytes(der, scalar.content, scalar.end - scalar.content, "erase");
}

/** Whether a PKCS#8 PrivateKeyInfo (borrowed DER) carries id-ecPublicKey (RSA keys are loaded by their own owner). */
export function isEcPkcs8(der: Bytes): boolean {
  try {
    const outer = readDer(der, 0, der.length, 48);
    const version = readDer(der, outer.content, outer.end, 2);
    const algorithm = readDer(der, version.end, outer.end, 48);
    return oidEquals(der, readDer(der, algorithm.content, algorithm.end, 6), EC_PUBLIC_KEY_OID);
  } catch (error) { return false; }
}
