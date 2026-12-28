/**
 * The NIST prime curves (P-256, P-384, P-521): field and point arithmetic, X.509 keys, and ECDSA verification.
 *
 * NOT constant time (the sums and differences subtract or add the modulus only when needed, early-exit compare): fit for public values. What p256.ts does with a secret scalar on
 * top of it is described there.
 */
import "native:string";
import { foreign, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
import { Bytes } from "../bytes";
import { montgomeryRaw } from "./rsa-montgomery-raw";

const invokeCurveProduct = foreign.indirect<(a: ptr, b: ptr, modulus: ptr, output: ptr, workspace: ptr, length: i32) => void>();
const curveProductAddress = foreign.addressOf(montgomeryRaw);
const BASE = 65536;
export const EC_PUBLIC_KEY_OID = [42, 134, 72, 206, 61, 2, 1];

/** A curve y^2 = x^3 - 3x + b; `size` is the bytes of a coordinate, and each number is written with whole 16-bit words. */
export type Curve = { size: number; oid: number[]; field: string; order: string; b: string; generatorX: string; generatorY: string };
export const P256: Curve = {
  size: 32,
  oid: [42, 134, 72, 206, 61, 3, 1, 7],
  field: "ffffffff00000001000000000000000000000000ffffffffffffffffffffffff",
  order: "ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551",
  b: "5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b",
  generatorX: "6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296",
  generatorY: "4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5",
};
export const P384: Curve = {
  size: 48,
  oid: [43, 129, 4, 0, 34],
  field: "fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffeffffffff0000000000000000ffffffff",
  order: "ffffffffffffffffffffffffffffffffffffffffffffffffc7634d81f4372ddf581a0db248b0a77aecec196accc52973",
  b: "b3312fa7e23ee7e4988e056be3f82d19181d9c6efe8141120314088f5013875ac656398d8a2ed19d2a85c8edd3ec2aef",
  generatorX: "aa87ca22be8b05378eb1c71ef320ad746e1d3b628ba79b9859f741e082542a385502f25dbf55296c3a545e3872760ab7",
  generatorY: "3617de4a96262c6f5d9e98bf9292dc29f8f41dbd289a147ce9da3113b5f0b8c00a60b1ce1d7e819d7a431d7c90ea0e5f",
};
export const P521: Curve = {
  size: 66,
  oid: [43, 129, 4, 0, 35],
  field: "01ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
  order: "01fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffa51868783bf2f966b7fcc0148f709a5d03bb5c9b8899c47aebb6fb71e91386409",
  b: "0051953eb9618e1c9a1f929a21a0b68540eea2da725b99b315f3b8b489918ef109e156193951ec7e937b1652c0bd3bb1bf073573df883d2c34f1ef451fd46b503f00",
  generatorX: "00c6858e06b70404e9cd9e3ecb662395b4429c648139053fb521f828af606b4d3dbaa14b5e77efe75928fe1dc127a2ffa8de3348b3c1856a429bf97e7e31c2e5bd66",
  generatorY: "011839296a789a3bc0045c8a5fb42c7d1bd998f54449579b446817afbd17273e662c97ee72995ef42640c550b9013fad0761353c7086a272c24088be94769fd16650",
};

export type Limbs = number[];
export type Modulus = { digits: Limbs; radixSquared: Limbs; one: Limbs };
export type Point = { x: Limbs; y: Limbs; z: Limbs };
export type Span = { content: number; end: number };
type Signature = { r: Limbs; s: Limbs };

export function empty(limbs: number): Limbs {
  const result: number[] = [];
  for (let i = 0; i < limbs; i++) result.push(0);
  return result;
}

export function limbsFromHex(hex: string): Limbs {
  const limbs = hex.byteLength / 4;
  const result = empty(limbs);
  for (let i = 0; i < limbs; i++) {
    const start = hex.byteLength - 4 - i * 4;
    let word = 0;
    for (let j = 0; j < 4; j++) {
      const code = hex.byteAt(start + j);
      const digit = code >= 48 && code <= 57 ? code - 48 : code >= 97 && code <= 102 ? code - 87 : -1;
      if (digit < 0) throw new Error("EC_CONSTANT");
      word = word * 16 + digit;
    }
    result[i] = word;
  }
  return result;
}

export function compare(left: Limbs, right: Limbs): number {
  for (let i = left.length - 1; i >= 0; i--) {
    if (left[i] < right[i]) return -1;
    if (left[i] > right[i]) return 1;
  }
  return 0;
}

export function isZero(value: Limbs): boolean {
  for (let i = 0; i < value.length; i++) if (value[i] !== 0) return false;
  return true;
}

export function subtractLimbs(value: Limbs, modulus: Limbs): void {
  let borrow = 0;
  for (let i = 0; i < modulus.length; i++) {
    const difference = value[i] - modulus[i] - borrow;
    borrow = difference < 0 ? 1 : 0;
    value[i] = difference + borrow * BASE;
  }
}

function doubleMod(value: Limbs, modulus: Limbs): void {
  let carry = 0;
  for (let i = 0; i < modulus.length; i++) {
    const word = value[i] * 2 + carry;
    value[i] = word & 65535;
    carry = word >>> 16;
  }
  if (carry !== 0 || compare(value, modulus) >= 0) subtractLimbs(value, modulus);
}

export function createModulus(hex: string): Modulus {
  const digits = limbsFromHex(hex);
  const radixSquared = empty(digits.length); radixSquared[0] = 1;
  for (let i = 0; i < digits.length * 32; i++) doubleMod(radixSquared, digits);
  const one = empty(digits.length); one[0] = 1;
  return { digits, radixSquared, one };
}

/** Montgomery product. The numbers go to raw words for it (rsa-montgomery-raw.ts), and what is left there, which may be of a secret, is erased. */
export function multiply(left: Limbs, right: Limbs, modulus: Modulus): Limbs {
  const limbs = modulus.digits.length;
  const field = limbs * 2;
  const arena = new Bytes(field * 6 + 4, "erase");
  const first = arena.data;
  for (let i = 0; i < limbs; i++) {
    mem.writeU16(first, i * 2, left[i]);
    mem.writeU16(first, field + i * 2, right[i]);
    mem.writeU16(first, field * 2 + i * 2, modulus.digits[i]);
  }
  const output = mem.addr(first) + field * 3;
  invokeCurveProduct(curveProductAddress, first, mem.addr(first) + field, mem.addr(first) + field * 2, output, mem.addr(first) + field * 4, limbs);
  const result: Limbs = [];
  for (let i = 0; i < limbs; i++) result.push(mem.readU16(output, i * 2));
  arena.close();
  return result;
}

export function add(left: Limbs, right: Limbs, modulus: Modulus): Limbs {
  const limbs = modulus.digits.length;
  const result = empty(limbs); let carry = 0;
  for (let i = 0; i < limbs; i++) {
    const word = left[i] + right[i] + carry;
    result[i] = word & 65535;
    carry = word >>> 16;
  }
  if (carry !== 0 || compare(result, modulus.digits) >= 0) subtractLimbs(result, modulus.digits);
  return result;
}

function subtract(left: Limbs, right: Limbs, modulus: Modulus): Limbs {
  const limbs = modulus.digits.length;
  const result = empty(limbs); let borrow = 0;
  for (let i = 0; i < limbs; i++) {
    const word = left[i] - right[i] - borrow;
    borrow = word < 0 ? 1 : 0;
    result[i] = word + borrow * BASE;
  }
  if (borrow !== 0) {
    let carry = 0;
    for (let i = 0; i < limbs; i++) {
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
  throw new Error("EC_SCALE");
}

export function toMontgomery(value: Limbs, modulus: Modulus): Limbs {
  return multiply(value, modulus.radixSquared, modulus);
}

export function bit(value: Limbs, position: number): number {
  return (value[Math.floor(position / 16)] >>> (position % 16)) & 1;
}

/** Fermat inversion; the exponent (p-2 or n-2) is public, so the multiply sequence is fixed even for a secret base. */
export function invert(value: Limbs, modulus: Modulus): Limbs {
  const exponent = empty(modulus.digits.length);
  for (let i = 0; i < exponent.length; i++) exponent[i] = modulus.digits[i];
  exponent[0] -= 2;
  let result = toMontgomery(modulus.one, modulus);
  for (let position = exponent.length * 16 - 1; position >= 0; position--) {
    result = multiply(result, result, modulus);
    if (bit(exponent, position) !== 0) result = multiply(result, value, modulus);
  }
  return result;
}

function infinity(modulus: Modulus): Point {
  const limbs = modulus.digits.length;
  return { x: empty(limbs), y: empty(limbs), z: empty(limbs) };
}
export function affine(x: Limbs, y: Limbs, modulus: Modulus): Point {
  return { x: toMontgomery(x, modulus), y: toMontgomery(y, modulus), z: toMontgomery(modulus.one, modulus) };
}

export function doublePoint(point: Point, modulus: Modulus): Point {
  if (isZero(point.z) || isZero(point.y)) return infinity(modulus);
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

export function addPoints(left: Point, right: Point, modulus: Modulus): Point {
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
  if (isZero(h)) return isZero(r) ? doublePoint(left, modulus) : infinity(modulus);
  const hSquared = multiply(h, h, modulus);
  const hCubed = multiply(h, hSquared, modulus);
  const u1hSquared = multiply(u1, hSquared, modulus);
  const x = subtract(subtract(multiply(r, r, modulus), hCubed, modulus), scaled(u1hSquared, 2, modulus), modulus);
  const y = subtract(multiply(r, subtract(u1hSquared, x, modulus), modulus), multiply(s1, hCubed, modulus), modulus);
  const z = multiply(h, multiply(left.z, right.z, modulus), modulus);
  return { x, y, z };
}

function onCurve(point: Point, curve: Curve, modulus: Modulus): boolean {
  const ySquared = multiply(point.y, point.y, modulus);
  const xSquared = multiply(point.x, point.x, modulus);
  const xCubed = multiply(xSquared, point.x, modulus);
  const threeX = scaled(point.x, 3, modulus);
  const curveB = toMontgomery(limbsFromHex(curve.b), modulus);
  return compare(ySquared, add(subtract(xCubed, threeX, modulus), curveB, modulus)) === 0;
}

export function readDer(bytes: Bytes, start: number, limit: number, tag: number): Span {
  if (start < 0 || start + 2 > limit || bytes.at(start) !== tag) throw new Error("EC_DER");
  let length = bytes.at(start + 1);
  let content = start + 2;
  if (length >= 128) {
    const count = length & 127;
    if (count < 1 || count > 2 || content + count > limit || bytes.at(content) === 0) throw new Error("EC_DER");
    length = 0;
    for (let i = 0; i < count; i++) length = length * 256 + bytes.at(content + i);
    if (length < 128) throw new Error("EC_DER");
    content += count;
  }
  if (length > limit - content) throw new Error("EC_DER");
  return { content, end: content + length };
}

export function oidEquals(bytes: Bytes, span: Span, expected: number[]): boolean {
  if (span.end - span.content !== expected.length) return false;
  for (let i = 0; i < expected.length; i++) if (bytes.at(span.content + i) !== expected[i]) return false;
  return true;
}

/** `limbs` words of a big-endian number of at most that size. */
export function fromBigEndian(bytes: Bytes, start: number, end: number, limbs: number): Limbs {
  const result = empty(limbs);
  for (let i = end - 1; i >= start; i--) {
    const index = end - 1 - i;
    result[Math.floor(index / 2)] += bytes.at(i) * (index % 2 === 0 ? 1 : 256);
  }
  return result;
}

export function generatorPoint(curve: Curve, field: Modulus): Point {
  return affine(limbsFromHex(curve.generatorX), limbsFromHex(curve.generatorY), field);
}

/** The uncompressed point (4, x, y) at `start`, checked to be on the curve: a point elsewhere would leak a private scalar. */
export function readPoint(bytes: Bytes, start: number, end: number, curve: Curve, field: Modulus): Point {
  const size = curve.size;
  if (end - start !== 1 + 2 * size || bytes.at(start) !== 4) throw new Error("EC_POINT_FORMAT");
  const x = fromBigEndian(bytes, start + 1, start + 1 + size, field.digits.length);
  const y = fromBigEndian(bytes, start + 1 + size, end, field.digits.length);
  if (compare(x, field.digits) >= 0 || compare(y, field.digits) >= 0) throw new Error("EC_POINT_RANGE");
  const point = affine(x, y, field);
  if (!onCurve(point, curve, field)) throw new Error("EC_POINT_CURVE");
  return point;
}

export function parsePublicKey(spki: Bytes, curve: Curve, field: Modulus): Point {
  if (spki.data === 0 || spki.length > 192) throw new Error("EC_SPKI");
  const outer = readDer(spki, 0, spki.length, 48);
  if (outer.end !== spki.length) throw new Error("EC_SPKI");
  const algorithm = readDer(spki, outer.content, outer.end, 48);
  const oid = readDer(spki, algorithm.content, algorithm.end, 6);
  const named = readDer(spki, oid.end, algorithm.end, 6);
  if (named.end !== algorithm.end || !oidEquals(spki, oid, EC_PUBLIC_KEY_OID) || !oidEquals(spki, named, curve.oid)) throw new Error("EC_SPKI");
  const key = readDer(spki, algorithm.end, outer.end, 3);
  if (key.end !== outer.end || key.end === key.content || spki.at(key.content) !== 0) throw new Error("EC_SPKI");
  return readPoint(spki, key.content + 1, key.end, curve, field);
}

function parseInteger(bytes: Bytes, value: Span, size: number, order: Modulus): Limbs {
  const length = value.end - value.content;
  if (length < 1 || length > size + 1 || (bytes.at(value.content) & 128) !== 0 ||
    (length > 1 && bytes.at(value.content) === 0 && (bytes.at(value.content + 1) & 128) === 0)) throw new Error("EC_SIGNATURE_DER");
  const start = length === size + 1 ? value.content + 1 : value.content;
  if (length === size + 1 && bytes.at(value.content) !== 0) throw new Error("EC_SIGNATURE_DER");
  const integer = fromBigEndian(bytes, start, value.end, order.digits.length);
  if (isZero(integer) || compare(integer, order.digits) >= 0) throw new Error("EC_SIGNATURE_RANGE");
  return integer;
}

function parseSignature(signature: Bytes, size: number, order: Modulus): Signature {
  if (signature.data === 0 || signature.length < 8 || signature.length > 2 * size + 9) throw new Error("EC_SIGNATURE_DER");
  const outer = readDer(signature, 0, signature.length, 48);
  if (outer.end !== signature.length) throw new Error("EC_SIGNATURE_DER");
  const rSpan = readDer(signature, outer.content, outer.end, 2);
  const sSpan = readDer(signature, rSpan.end, outer.end, 2);
  if (sSpan.end !== outer.end) throw new Error("EC_SIGNATURE_DER");
  return { r: parseInteger(signature, rSpan, size, order), s: parseInteger(signature, sSpan, size, order) };
}

/** The digest as a scalar: its leftmost bytes when it is longer than the order (every digest and order here is of whole bytes, or shorter). */
export function digestScalar(digest: Bytes, size: number, order: Modulus): Limbs {
  const hash = fromBigEndian(digest, 0, digest.length < size ? digest.length : size, order.digits.length);
  if (compare(hash, order.digits) >= 0) subtractLimbs(hash, order.digits);
  return hash;
}

/** ECDSA over a digest the caller made. Borrows all inputs. A malformed SPKI throws; a malformed signature is false. */
export function verifyEcdsaDigest(curve: Curve, spki: Bytes, digest: Bytes, signature: Bytes): boolean {
  const field = createModulus(curve.field);
  const order = createModulus(curve.order);
  const publicKey = parsePublicKey(spki, curve, field);
  let parsed: Signature;
  try { parsed = parseSignature(signature, curve.size, order); }
  catch (error) { return false; }
  const inverse = invert(toMontgomery(parsed.s, order), order);
  const u1 = multiply(multiply(toMontgomery(digestScalar(digest, curve.size, order), order), inverse, order), order.one, order);
  const u2 = multiply(multiply(toMontgomery(parsed.r, order), inverse, order), order.one, order);
  const generator = generatorPoint(curve, field);
  const generatorPlusKey = addPoints(generator, publicKey, field);
  let point = infinity(field);
  for (let position = order.digits.length * 16 - 1; position >= 0; position--) {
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
  if (compare(affineX, order.digits) >= 0) subtractLimbs(affineX, order.digits);
  return compare(affineX, parsed.r) === 0;
}
