/**
 * What a P-256 private scalar does: deterministic (RFC 6979) ECDSA signing, and the ECDHE share.
 *
 * Signing security (see tls/README.md): the nonce k is HMAC-DRBG derived from (d, H(m)), never random, never reused for
 * a different message. The scalar multiplication is a Montgomery ladder over a fixed 257-bit scalar (k+n or k+2n), so the
 * sequence of point operations and the bit swaps (mask, no branch) do not depend on the secret bits. The FIELD arithmetic
 * (prime-curve.ts) is NOT constant time: only a statement about the operation sequence is made, not about cycle counts.
 */
import { Bytes } from "../bytes";
import { randomBytes } from "../random";
import { copyBytes, hmacSha256, sha256, wipe } from "./crypto";
import {
  EC_PUBLIC_KEY_OID, P256, add, addPoints, bit, compare, createModulus, digestScalar, doublePoint, empty, fromBigEndian, generatorPoint, invert,
  isZero, multiply, oidEquals, parsePublicKey, readDer, readPoint, subtractLimbs, toMontgomery, verifyEcdsaDigest, type Limbs, type Modulus, type Point,
} from "./prime-curve";

const LIMBS = 16;

/** ECDSA P-256 with SHA-256. Borrows all inputs. A malformed SPKI throws; a malformed signature is false. */
export function verifyEcdsaP256Sha256(spki: Bytes, message: Bytes, signature: Bytes): boolean {
  const digest = sha256(message);
  try { return verifyEcdsaDigest(P256, spki, digest, signature); } finally { wipe(digest); }
}

// --- signing ---------------------------------------------------------------------------------------------------------

const WIDE = LIMBS + 1;
const MAX_NONCE_ATTEMPTS = 64;
const SEC1_VERSION = 1;

function zeroLimbs(value: Limbs): void { for (let i = 0; i < value.length; i++) value[i] = 0; }

function limbsToBytes(value: Limbs): Bytes {
  const out = new Bytes(32, "erase");
  for (let j = 31; j >= 0; j--) out.push((value[j >>> 1] >>> (8 * (j & 1))) & 255);
  return out;
}

function widen(value: Limbs): Limbs {
  const out = empty(LIMBS);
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
      const candidate = fromBigEndian(t, 0, 32, LIMBS);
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
  const order = createModulus(P256.order);
  const hash = digestScalar(digest, 32, order);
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
    const value = fromBigEndian(padded, 0, 32, LIMBS);
    const inRange = !isZero(value) && compare(value, createModulus(P256.order).digits) < 0;
    zeroLimbs(value);
    if (!inRange) { padded.close(); throw new Error("P256_PRIVATE_RANGE"); }
    this.secret = padded;
  }

  /** A new scalar from the system's entropy. */
  static random(): EcP256PrivateKey {
    const order = createModulus(P256.order);
    for (let tries = 0; tries < MAX_NONCE_ATTEMPTS; tries++) {
      const bytes = randomBytes(32);
      try {
        const value = fromBigEndian(bytes, 0, 32, LIMBS);
        const inRange = !isZero(value) && compare(value, order.digits) < 0;
        zeroLimbs(value);
        if (inRange) return new EcP256PrivateKey(bytes);
      } finally { wipe(bytes); }
    }
    throw new Error("P256_NONCE");
  }

  /** This scalar times `point`, in affine coordinates. */
  private times(point: Point, field: Modulus): Point {
    const secret = this.secret;
    if (secret === null) throw new Error("P256_KEY_CLOSED");
    const d = fromBigEndian(secret, 0, 32, LIMBS);
    const scalar = fixedLengthScalar(d, createModulus(P256.order));
    try { return affineOf(ladder(scalar, point, field), field); }
    finally { zeroLimbs(d); zeroLimbs(scalar); }
  }

  /** The public point, uncompressed (65 bytes). */
  publicPoint(): Bytes {
    const field = createModulus(P256.field);
    const point = this.times(generatorPoint(P256, field), field);
    const out = new Bytes(65);
    out.push(4);
    for (const coordinate of [point.x, point.y]) {
      const bytes = limbsToBytes(multiply(coordinate, field.one, field));
      out.append(bytes);
      bytes.close();
    }
    return out;
  }

  /** ECDH with the peer's uncompressed point (borrowed; one off the curve throws): the shared x, 32 bytes. */
  agree(peer: Bytes): Bytes {
    const field = createModulus(P256.field);
    const point = this.times(readPoint(peer, 0, peer.length, P256, field), field);
    const x = multiply(point.x, field.one, field);
    zeroLimbs(point.x); zeroLimbs(point.y);
    try { return limbsToBytes(x); } finally { zeroLimbs(x); }
  }

  /** ECDSA with SHA-256 over `message`, DER encoded (SEQUENCE { r, s }, minimal integers). */
  sign(message: Bytes): Bytes {
    const secret = this.secret;
    if (secret === null) throw new Error("P256_KEY_CLOSED");
    const field = createModulus(P256.field);
    const order = createModulus(P256.order);
    const digest = sha256(message);
    const hash = digestScalar(digest, 32, order);
    wipe(digest);
    const reduced = limbsToBytes(hash);
    const drbg = new Rfc6979(secret, reduced);
    const d = fromBigEndian(secret, 0, 32, LIMBS);
    const generator = generatorPoint(P256, field);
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
    if (compare(x, order.digits) >= 0) subtractLimbs(x, order.digits);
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
    const field = createModulus(P256.field);
    const claimed = parsePublicKey(spki, P256, field);
    const own = this.times(generatorPoint(P256, field), field);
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
  if (!oidEquals(der, { content: curve, end: curveEnd }, P256.oid)) throw new Error("P256_CURVE_UNSUPPORTED");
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
