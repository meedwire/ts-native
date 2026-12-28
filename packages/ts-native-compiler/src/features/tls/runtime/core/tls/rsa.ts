/** RSA public signature verification over the exact bytes supplied by X.509. */
import { foreign, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
import { Bytes } from "../bytes";
import { copyBytes, setByte, sha256, constantTimeEqual, wipe, zeroBytes } from "./crypto";
import { hashOf, type HashName } from "./hash";
import { montgomeryRaw } from "./rsa-montgomery-raw";
import { compareRaw, copyIntegerRaw, limbsToBytesRaw, radixSquaredRaw } from "./rsa-owner-raw";

const invokePublicProduct = foreign.indirect<(a: ptr, b: ptr, modulus: ptr, output: ptr, workspace: ptr, length: i32) => void>();
const publicProductAddress = foreign.addressOf(montgomeryRaw);
const invokePublicCopy = foreign.indirect<(input: ptr, start: i32, end: i32, output: ptr, length: i32) => void>();
const publicCopyAddress = foreign.addressOf(copyIntegerRaw);
const invokePublicCompare = foreign.indirect<(a: ptr, b: ptr, length: i32) => i32>();
const publicCompareAddress = foreign.addressOf(compareRaw);
const invokePublicRadix = foreign.indirect<(modulus: ptr, output: ptr, scratch: ptr, length: i32) => void>();
const publicRadixAddress = foreign.addressOf(radixSquaredRaw);
const invokePublicBytes = foreign.indirect<(input: ptr, output: ptr, byteLength: i32) => void>();
const publicBytesAddress = foreign.addressOf(limbsToBytesRaw);
const RSA_OID = [42, 134, 72, 134, 247, 13, 1, 1, 1];
// RFC 8017, Appendix B.1 SHA-256 DigestInfo DER prefix.
export const SHA256_DIGEST_INFO = [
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

/** signature^e mod n in raw words. What is left there may be of a secret (rsaPublicOperation of who encrypts), and is erased. */
function recoverEncodedMessage(key: RsaKey, signature: Bytes): Bytes | null {
  if (signature.data === 0 || signature.length !== key.modulusBytes) return null;
  const limbs = key.modulus.length;
  const field = limbs * 2;
  const arena = new Bytes(field * 8 + 4, "erase");
  try {
    const modulus = arena.data;
    const representative = mem.addr(modulus) + field;
    const squaredRadix = representative + field;
    const one = squaredRadix + field;
    const base = one + field;
    const result = base + field;
    const workspace = result + field;
    for (let i = 0; i < limbs; i++) {
      mem.writeU16(modulus, i * 2, key.modulus[i]);
      mem.writeU16(one, i * 2, i === 0 ? 1 : 0);
    }
    invokePublicCopy(publicCopyAddress, signature.data, 0, signature.length, representative, limbs);
    if (invokePublicCompare(publicCompareAddress, representative, modulus, limbs) >= 0) return null;
    invokePublicRadix(publicRadixAddress, modulus, squaredRadix, workspace, limbs);
    const multiply = (left: number, right: number, output: number): void => {
      invokePublicProduct(publicProductAddress, left, right, modulus, output, workspace, limbs);
    };
    multiply(representative, squaredRadix, base);
    multiply(one, squaredRadix, result);
    for (let i = 0; i < key.exponent.length; i++) {
      const octet = key.exponent[i];
      for (let bit = 7; bit >= 0; bit--) {
        multiply(result, result, result);
        if ((octet & (1 << bit)) !== 0) multiply(result, base, result);
      }
    }
    multiply(result, one, result);
    const output = zeroBytes(key.modulusBytes);
    invokePublicBytes(publicBytesAddress, result, output.data, key.modulusBytes);
    return output;
  } finally { arena.close(); }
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
  const digest = sha256(message);
  try { return verifyRsaPkcs1v15Digest(spki, "sha256", digest, signature); } finally { wipe(digest); }
}

/** The DigestInfo prefix of each hash: SHA-256's with the lengths and the last byte of the OID its own. */
function digestInfoByte(index: number, hash: HashName): number {
  const extra = hash === "sha256" ? 0 : hash === "sha384" ? 16 : 32;
  if (index === 1 || index === SHA256_DIGEST_INFO.length - 1) return SHA256_DIGEST_INFO[index] + extra;
  if (index === 14) return hash === "sha256" ? 1 : hash === "sha384" ? 2 : 3;
  return SHA256_DIGEST_INFO[index];
}

/** PKCS#1 v1.5 over a digest the caller made: the whole padded block is compared, nothing in it is parsed. */
export function verifyRsaPkcs1v15Digest(spki: Bytes, hash: HashName, digest: Bytes, signature: Bytes): boolean {
  const encoded = recoverEncodedMessage(parseRsaSpki(spki), signature);
  if (encoded === null) return false;
  try {
    const paddingLength = encoded.length - SHA256_DIGEST_INFO.length - digest.length - 3;
    if (paddingLength < 8) return false;
    let difference = encoded.at(0) | (encoded.at(1) ^ 1);
    for (let i = 0; i < paddingLength; i++) difference = difference | (encoded.at(i + 2) ^ 255);
    difference = difference | encoded.at(paddingLength + 2);
    const prefixStart = paddingLength + 3;
    for (let i = 0; i < SHA256_DIGEST_INFO.length; i++) difference = difference | (encoded.at(prefixStart + i) ^ digestInfoByte(i, hash));
    const digestStart = prefixStart + SHA256_DIGEST_INFO.length;
    for (let i = 0; i < digest.length; i++) difference = difference | (encoded.at(digestStart + i) ^ digest.at(i));
    return difference === 0;
  } finally { wipe(encoded); }
}

/** RSA-PSS with SHA-256, MGF1-SHA-256 and an explicit expected salt length. */
export function verifyRsaPssSha256(spki: Bytes, message: Bytes, signature: Bytes, saltLength: number = 32): boolean {
  return verifyRsaPssHash(spki, "sha256", message, signature, saltLength);
}

/** RSA-PSS with one hash for the message and MGF1; the salt is as long as the hash unless `salt` says otherwise. */
export function verifyRsaPssHash(spki: Bytes, hash: HashName, message: Bytes, signature: Bytes, salt: number = -1): boolean {
  const key = parseRsaSpki(spki);
  const hashLength = hash === "sha256" ? 32 : hash === "sha384" ? 48 : 64;
  const saltLength = salt === -1 ? hashLength : salt;
  const emBits = key.modulusBits - 1;
  const emLength = Math.ceil(emBits / 8);
  if (saltLength < 0 || saltLength % 1 !== 0 || saltLength > emLength - hashLength - 2) return false;
  const encoded = recoverEncodedMessage(key, signature);
  if (encoded === null) return false;
  const start = encoded.length - emLength;
  const dbLength = emLength - hashLength - 1;
  if (start < 0 || (start === 1 && encoded.at(0) !== 0) || encoded.at(encoded.length - 1) !== 188) {
    wipe(encoded); return false;
  }
  try {
    const db = copyBytes(encoded, start, dbLength);
    try {
      const h = copyBytes(encoded, start + dbLength, hashLength);
      try {
        const hashInput = copyBytes(h);
        try {
          hashInput.push(0); hashInput.push(0); hashInput.push(0); hashInput.push(0);
          const messageHash = hashOf(hash, message);
          try {
            const unusedBits = emLength * 8 - emBits;
            const lowMask = 255 >>> unusedBits;
            if ((db.at(0) & (255 ^ lowMask)) !== 0) return false;
            let counter = 0;
            for (let offset = 0; offset < dbLength; offset += hashLength) {
              setByte(hashInput, hashLength, Math.floor(counter / 16777216));
              setByte(hashInput, hashLength + 1, Math.floor(counter / 65536));
              setByte(hashInput, hashLength + 2, Math.floor(counter / 256));
              setByte(hashInput, hashLength + 3, counter);
              const mask = hashOf(hash, hashInput);
              try {
                for (let i = 0; i < hashLength && offset + i < dbLength; i++) setByte(db, offset + i, db.at(offset + i) ^ mask.at(i));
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
              const expected = hashOf(hash, mPrime);
              try { return constantTimeEqual(h, expected); }
              finally { wipe(expected); }
            } finally { wipe(mPrime); }
          } finally { wipe(messageHash); }
        } finally { wipe(hashInput); }
      } finally { wipe(h); }
    } finally { wipe(db); }
  } finally { wipe(encoded); }
}
