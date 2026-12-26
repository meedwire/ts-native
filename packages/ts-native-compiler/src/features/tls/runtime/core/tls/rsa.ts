/** RSA public signature verification over the exact bytes supplied by X.509. */
import { Bytes } from "../bytes";
import { copyBytes, setByte, sha256, constantTimeEqual, wipe, zeroBytes } from "./crypto";

const LIMB_BASE = 65536;
const RSA_OID = [42, 134, 72, 134, 247, 13, 1, 1, 1];
// RFC 8017, Appendix B.1 SHA-256 DigestInfo DER prefix.
const SHA256_DIGEST_INFO = [
  48, 49, 48, 13, 6, 9, 96, 134, 72, 1, 101, 3, 4, 2, 1, 5, 0, 4, 32,
];

type DerSpan = { tag: number; start: number; content: number; end: number };
type RsaKey = { modulus: number[]; exponent: number[]; modulusBytes: number; modulusBits: number };

function der(bytes: Bytes, start: number, limit: number, tag: number): DerSpan {
  if (start < 0 || start + 2 > limit || limit > bytes.length || bytes.at(start) !== tag) throw new Error("RSA_SPKI_DER");
  const first = bytes.at(start + 1);
  let length = first; let content = start + 2;
  if (first >= 128) {
    const count = first & 127;
    if (count < 1 || count > 2 || content + count > limit || bytes.at(content) === 0) throw new Error("RSA_SPKI_DER");
    length = 0;
    for (let i = 0; i < count; i++) length = length * 256 + bytes.at(content + i);
    if (length < 128) throw new Error("RSA_SPKI_DER");
    content = content + count;
  }
  if (length > limit - content) throw new Error("RSA_SPKI_DER");
  return { tag, start, content, end: content + length };
}

function positiveInteger(bytes: Bytes, value: DerSpan): number {
  const length = value.end - value.content;
  if (length < 1 || (bytes.at(value.content) & 128) !== 0 ||
    (length > 1 && bytes.at(value.content) === 0 && (bytes.at(value.content + 1) & 128) === 0)) {
    throw new Error("RSA_SPKI_INTEGER");
  }
  return value.content + (bytes.at(value.content) === 0 ? 1 : 0);
}

function parseRsaSpki(spki: Bytes): RsaKey {
  const outer = der(spki, 0, spki.length, 48);
  if (outer.end !== spki.length) throw new Error("RSA_SPKI_DER");
  const algorithm = der(spki, outer.content, outer.end, 48);
  const oid = der(spki, algorithm.content, algorithm.end, 6);
  if (oid.end - oid.content !== RSA_OID.length) throw new Error("RSA_SPKI_ALGORITHM");
  for (let i = 0; i < RSA_OID.length; i++) if (spki.at(oid.content + i) !== RSA_OID[i]) throw new Error("RSA_SPKI_ALGORITHM");
  const parameters = der(spki, oid.end, algorithm.end, 5);
  if (parameters.content !== parameters.end || parameters.end !== algorithm.end) throw new Error("RSA_SPKI_ALGORITHM");
  const keyBits = der(spki, algorithm.end, outer.end, 3);
  if (keyBits.end !== outer.end || keyBits.content === keyBits.end || spki.at(keyBits.content) !== 0) throw new Error("RSA_SPKI_DER");
  const key = der(spki, keyBits.content + 1, keyBits.end, 48);
  if (key.end !== keyBits.end) throw new Error("RSA_SPKI_DER");
  const modulus = der(spki, key.content, key.end, 2);
  const exponent = der(spki, modulus.end, key.end, 2);
  if (exponent.end !== key.end) throw new Error("RSA_SPKI_DER");
  const modulusStart = positiveInteger(spki, modulus);
  const exponentStart = positiveInteger(spki, exponent);
  const modulusBytes = modulus.end - modulusStart;
  if (modulusBytes < 256 || modulusBytes > 512 || exponent.end - exponentStart < 1 || exponent.end - exponentStart > 8) {
    throw new Error("RSA_KEY_LIMIT");
  }
  const first = spki.at(modulusStart);
  let firstBits = 0; let probe = first;
  while (probe > 0) { firstBits++; probe = Math.floor(probe / 2); }
  const modulusBits = (modulusBytes - 1) * 8 + firstBits;
  if (modulusBits < 2048 || modulusBits > 4096 || spki.at(modulus.end - 1) % 2 === 0 ||
    spki.at(exponent.end - 1) % 2 === 0) throw new Error("RSA_KEY_LIMIT");
  let exponentNontrivial = false;
  for (let i = exponentStart; i < exponent.end; i++) if (spki.at(i) !== 0) exponentNontrivial = true;
  if (!exponentNontrivial || exponent.end - exponentStart === 1 && spki.at(exponentStart) < 3) throw new Error("RSA_KEY_LIMIT");

  const limbCount = Math.ceil(modulusBits / 16);
  const limbs: number[] = [];
  for (let i = 0; i < limbCount; i++) {
    const low = modulus.end - 1 - i * 2;
    const high = low - 1;
    limbs.push(spki.at(low) + (high >= modulusStart ? spki.at(high) * 256 : 0));
  }
  const exponentBytes: number[] = [];
  for (let i = exponentStart; i < exponent.end; i++) exponentBytes.push(spki.at(i));
  return { modulus: limbs, exponent: exponentBytes, modulusBytes, modulusBits };
}

function zeroLimbs(length: number): number[] {
  const limbs: number[] = [];
  for (let i = 0; i < length; i++) limbs.push(0);
  return limbs;
}
function compareLimbs(a: number[], b: number[]): number {
  for (let i = a.length - 1; i >= 0; i--) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return 0;
}
function subtractMod(value: number[], modulus: number[]): void {
  let borrow = 0;
  for (let i = 0; i < modulus.length; i++) {
    let difference = value[i] - modulus[i] - borrow;
    borrow = difference < 0 ? 1 : 0;
    if (borrow !== 0) difference = difference + LIMB_BASE;
    value[i] = difference;
  }
}
function doubleMod(value: number[], modulus: number[]): void {
  let carry = 0;
  for (let i = 0; i < modulus.length; i++) {
    const doubled = value[i] * 2 + carry;
    value[i] = doubled % LIMB_BASE;
    carry = Math.floor(doubled / LIMB_BASE);
  }
  if (carry !== 0 || compareLimbs(value, modulus) >= 0) subtractMod(value, modulus);
}
function montgomeryInverse(low: number): number {
  let inverse = 1;
  for (let i = 0; i < 4; i++) {
    inverse = (inverse * (2 - low * inverse)) % LIMB_BASE;
    if (inverse < 0) inverse = inverse + LIMB_BASE;
  }
  return (LIMB_BASE - inverse) % LIMB_BASE;
}

/** CIOS Montgomery multiplication in 16-bit limbs; all intermediates fit exact JS integers. */
function montgomeryMultiply(a: number[], b: number[], modulus: number[], inverse: number): number[] {
  const length = modulus.length;
  const work = zeroLimbs(length + 2);
  for (let i = 0; i < length; i++) {
    let carry = 0;
    for (let j = 0; j < length; j++) {
      const value = work[j] + a[j] * b[i] + carry;
      work[j] = value % LIMB_BASE;
      carry = Math.floor(value / LIMB_BASE);
    }
    let value = work[length] + carry;
    work[length] = value % LIMB_BASE;
    work[length + 1] = work[length + 1] + Math.floor(value / LIMB_BASE);
    const factor = (work[0] * inverse) % LIMB_BASE;
    carry = 0;
    for (let j = 0; j < length; j++) {
      value = work[j] + factor * modulus[j] + carry;
      work[j] = value % LIMB_BASE;
      carry = Math.floor(value / LIMB_BASE);
    }
    value = work[length] + carry;
    work[length] = value % LIMB_BASE;
    work[length + 1] = work[length + 1] + Math.floor(value / LIMB_BASE);
    for (let j = 0; j <= length; j++) work[j] = work[j + 1];
    work[length + 1] = 0;
  }
  const result = zeroLimbs(length);
  for (let i = 0; i < length; i++) result[i] = work[i];
  if (work[length] !== 0 || compareLimbs(result, modulus) >= 0) subtractMod(result, modulus);
  return result;
}

function recoverEncodedMessage(key: RsaKey, signature: Bytes): Bytes | null {
  if (signature.data === 0 || signature.length !== key.modulusBytes) return null;
  const length = key.modulus.length;
  const representative = zeroLimbs(length);
  for (let i = 0; i < signature.length; i++) {
    const reverse = signature.length - 1 - i;
    representative[Math.floor(i / 2)] = representative[Math.floor(i / 2)] + signature.at(reverse) * (i % 2 === 0 ? 1 : 256);
  }
  if (compareLimbs(representative, key.modulus) >= 0) return null;
  const inverse = montgomeryInverse(key.modulus[0]);
  const squaredRadix = zeroLimbs(length); squaredRadix[0] = 1;
  for (let i = 0; i < length * 32; i++) doubleMod(squaredRadix, key.modulus);
  const one = zeroLimbs(length); one[0] = 1;
  const base = montgomeryMultiply(representative, squaredRadix, key.modulus, inverse);
  let result = montgomeryMultiply(one, squaredRadix, key.modulus, inverse);
  for (let i = 0; i < key.exponent.length; i++) {
    const octet = key.exponent[i];
    for (let bit = 7; bit >= 0; bit--) {
      result = montgomeryMultiply(result, result, key.modulus, inverse);
      if ((octet & (1 << bit)) !== 0) result = montgomeryMultiply(result, base, key.modulus, inverse);
    }
  }
  const decoded = montgomeryMultiply(result, one, key.modulus, inverse);
  const output = new Bytes(key.modulusBytes);
  try {
    for (let i = key.modulusBytes - 1; i >= 0; i--) {
      const limb = decoded[Math.floor(i / 2)];
      output.push(i % 2 === 0 ? limb % 256 : Math.floor(limb / 256));
    }
    return output;
  } catch (error) { wipe(output); throw error; }
}

/** RSAEP (RFC 8017 §5.1.1): m^e mod n over a modulus-length input; null when it is not below the modulus. */
export function rsaPublicOperation(spki: Bytes, input: Bytes): Bytes | null {
  return recoverEncodedMessage(parseRsaSpki(spki), input);
}

/** The key's modulus length in bytes (k). */
export function rsaModulusLength(spki: Bytes): number {
  return parseRsaSpki(spki).modulusBytes;
}

/** PKCS#1 v1.5 with an exact SHA-256 DigestInfo DER encoding. */
export function verifyRsaPkcs1v15Sha256(spki: Bytes, message: Bytes, signature: Bytes): boolean {
  const key = parseRsaSpki(spki);
  const encoded = recoverEncodedMessage(key, signature);
  if (encoded === null) return false;
  try {
    const digest = sha256(message);
    try {
      const paddingLength = encoded.length - SHA256_DIGEST_INFO.length - digest.length - 3;
      if (paddingLength < 8) return false;
      let difference = encoded.at(0) | (encoded.at(1) ^ 1);
      for (let i = 0; i < paddingLength; i++) difference = difference | (encoded.at(i + 2) ^ 255);
      difference = difference | encoded.at(paddingLength + 2);
      const prefixStart = paddingLength + 3;
      for (let i = 0; i < SHA256_DIGEST_INFO.length; i++) difference = difference | (encoded.at(prefixStart + i) ^ SHA256_DIGEST_INFO[i]);
      const digestStart = prefixStart + SHA256_DIGEST_INFO.length;
      for (let i = 0; i < digest.length; i++) difference = difference | (encoded.at(digestStart + i) ^ digest.at(i));
      return difference === 0;
    } finally { wipe(digest); }
  } finally { wipe(encoded); }
}

/** RSA-PSS with SHA-256, MGF1-SHA-256 and an explicit expected salt length. */
export function verifyRsaPssSha256(spki: Bytes, message: Bytes, signature: Bytes, saltLength: number = 32): boolean {
  const key = parseRsaSpki(spki);
  const emBits = key.modulusBits - 1;
  const emLength = Math.ceil(emBits / 8);
  if (saltLength < 0 || saltLength % 1 !== 0 || saltLength > emLength - 34) return false;
  const encoded = recoverEncodedMessage(key, signature);
  if (encoded === null) return false;
  const start = encoded.length - emLength;
  const dbLength = emLength - 33;
  if (start < 0 || (start === 1 && encoded.at(0) !== 0) || encoded.at(encoded.length - 1) !== 188) {
    wipe(encoded); return false;
  }
  try {
    const db = copyBytes(encoded, start, dbLength);
    try {
      const h = copyBytes(encoded, start + dbLength, 32);
      try {
        const hashInput = copyBytes(h);
        try {
          hashInput.push(0); hashInput.push(0); hashInput.push(0); hashInput.push(0);
          const messageHash = sha256(message);
          try {
            const unusedBits = emLength * 8 - emBits;
            const lowMask = 255 >>> unusedBits;
            if ((db.at(0) & (255 ^ lowMask)) !== 0) return false;
            let counter = 0;
            for (let offset = 0; offset < dbLength; offset += 32) {
              setByte(hashInput, 32, Math.floor(counter / 16777216));
              setByte(hashInput, 33, Math.floor(counter / 65536));
              setByte(hashInput, 34, Math.floor(counter / 256));
              setByte(hashInput, 35, counter);
              const mask = sha256(hashInput);
              try {
                for (let i = 0; i < 32 && offset + i < dbLength; i++) setByte(db, offset + i, db.at(offset + i) ^ mask.at(i));
              } finally { wipe(mask); }
              counter++;
            }
            setByte(db, 0, db.at(0) & lowMask);
            const paddingLength = dbLength - saltLength - 1;
            let difference = 0;
            for (let i = 0; i < paddingLength; i++) difference = difference | db.at(i);
            difference = difference | (db.at(paddingLength) ^ 1);
            if (difference !== 0) return false;
            const mPrime = zeroBytes(8);
            try {
              mPrime.append(messageHash);
              mPrime.append(db, dbLength - saltLength, saltLength);
              const expected = sha256(mPrime);
              try { return constantTimeEqual(h, expected); }
              finally { wipe(expected); }
            } finally { wipe(mPrime); }
          } finally { wipe(messageHash); }
        } finally { wipe(hashInput); }
      } finally { wipe(h); }
    } finally { wipe(db); }
  } finally { wipe(encoded); }
}
