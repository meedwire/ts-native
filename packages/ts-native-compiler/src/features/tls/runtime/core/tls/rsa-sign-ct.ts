/** RSA signing (PSS and PKCS#1 v1.5, SHA-256) with erased private-key and CRT ownership. */
import { Bytes } from "../bytes";
import { randomBytes } from "../random";
import { copyBytes, setByte, sha256, wipe, zeroBytes } from "./crypto";
import { foreign, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
import { SHA256_DIGEST_INFO } from "./rsa";
import { modPowRaw, montgomeryRaw } from "./rsa-montgomery-raw";
import { addMaskedRaw, addRaw, compareRaw, copyExponentRaw, copyIntegerRaw,
  equalRaw, exponentMinusTwoRaw, limbsToBytesRaw, multiplyLongRaw, nonzeroRaw,
  radixSquaredRaw, reduceBytesRaw, reduceLimbsRaw, subtractRaw, verifySignatureRaw,
  integerBitLengthRaw } from "./rsa-owner-raw";

const invokeMontgomeryRaw = foreign.indirect<(
  a: ptr, b: ptr, modulus: ptr, output: ptr, workspace: ptr, length: i32,
) => void>();
const invokeModPowRaw = foreign.indirect<(
  base: ptr, exponent: ptr, exponentLength: i32, modulus: ptr,
  radixSquared: ptr, output: ptr, arena: ptr, length: i32,
) => void>();
const montgomeryRawAddress = foreign.addressOf(montgomeryRaw);
const modPowRawAddress = foreign.addressOf(modPowRaw);
const RSA_OID = [42, 134, 72, 134, 247, 13, 1, 1, 1];
export const RSA_SIGN_KEY_LIMIT = 8192;
export const RSA_PSS_SALT_LENGTH = 32;

/** For n=pq, bits(p)+bits(q) <= bits(n)+1. Since both accepted factors
 * have at least 1024 bits, neither can exceed bits(n)-1023 (or 2048).
 * This width depends only on the public modulus, never on a private factor. */
function publicPrimeLimbCount(modulusBits: number): number {
  return Math.ceil(Math.min(2048, modulusBits - 1023) / 16);
}

type DerSpan = { content: number; end: number };
type IntegerSpan = { start: number; end: number };

function der(input: Bytes, start: number, end: number, tag: number): DerSpan {
  if (start < 0 || start + 2 > end || end > input.length || input.at(start) !== tag) throw new Error("RSA_SIGN_DER");
  const first = input.at(start + 1);
  let length = first; let content = start + 2;
  if (first >= 128) {
    const count = first & 127;
    if (count < 1 || count > 2 || content + count > end || input.at(content) === 0) throw new Error("RSA_SIGN_DER");
    length = 0;
    for (let i = 0; i < count; i++) length = length * 256 + input.at(content + i);
    if (length < 128) throw new Error("RSA_SIGN_DER");
    content += count;
  }
  if (length > end - content) throw new Error("RSA_SIGN_DER");
  return { content, end: content + length };
}
function integer(input: Bytes, start: number, end: number): IntegerSpan {
  const field = der(input, start, end, 2);
  const count = field.end - field.content;
  if (count < 1 || (input.at(field.content) & 128) !== 0 ||
    (count > 1 && input.at(field.content) === 0 && (input.at(field.content + 1) & 128) === 0)) {
    throw new Error("RSA_SIGN_INTEGER");
  }
  const valueStart = field.content + (count > 1 && input.at(field.content) === 0 ? 1 : 0);
  return { start: valueStart, end: field.end };
}
function integerEnd(input: Bytes, start: number, end: number): number { return der(input, start, end, 2).end; }
function bitLength(input: Bytes, value: IntegerSpan): number {
  return invokeIntegerBitLength(integerBitLengthAddress, input.data, value.start, value.end);
}
function encodedPss(message: Bytes, salt: Bytes, modulusBits: number, modulusBytes: number): Bytes {
  const emBits = modulusBits - 1;
  const emLength = Math.ceil(emBits / 8);
  const dbLength = emLength - 33;
  if (dbLength < RSA_PSS_SALT_LENGTH + 1) throw new Error("RSA_SIGN_KEY_LIMIT");
  const messageHash = sha256(message);
  let mPrime: Bytes | null = null;
  let h: Bytes | null = null;
  let db: Bytes | null = null;
  try {
    mPrime = zeroBytes(8, "erase");
    mPrime.append(messageHash); mPrime.append(salt);
    h = sha256(mPrime);
    db = zeroBytes(dbLength);
    setByte(db, dbLength - RSA_PSS_SALT_LENGTH - 1, 1);
    for (let i = 0; i < RSA_PSS_SALT_LENGTH; i++) setByte(db, dbLength - RSA_PSS_SALT_LENGTH + i, salt.at(i));
    const maskInput = copyBytes(h, 0, -1, "erase");
    try {
      maskInput.push(0); maskInput.push(0); maskInput.push(0); maskInput.push(0);
      let counter = 0;
      for (let offset = 0; offset < dbLength; offset += 32) {
        setByte(maskInput, 32, Math.floor(counter / 16777216));
        setByte(maskInput, 33, Math.floor(counter / 65536));
        setByte(maskInput, 34, Math.floor(counter / 256));
        setByte(maskInput, 35, counter);
        const mask = sha256(maskInput);
        try {
          for (let i = 0; i < 32 && offset + i < dbLength; i++) setByte(db, offset + i, db.at(offset + i) ^ mask.at(i));
        } finally { wipe(mask); }
        counter++;
      }
      setByte(db, 0, db.at(0) & (255 >>> (emLength * 8 - emBits)));
      const encoded = new Bytes(modulusBytes);
      try {
        if (modulusBytes > emLength) encoded.push(0);
        encoded.append(db); encoded.append(h); encoded.push(188);
        return encoded;
      } catch (error) { wipe(encoded); throw error; }
    } finally { wipe(maskInput); }
  } finally {
    wipe(messageHash);
    if (mPrime !== null) wipe(mPrime);
    if (h !== null) wipe(h);
    if (db !== null) wipe(db);
  }
}
/** EMSA-PKCS1-v1_5 (RFC 8017 9.2): 00 01 FF..FF 00 DigestInfo. The leading zero keeps it below the modulus. */
function encodedPkcs1v15(message: Bytes, modulusBytes: number): Bytes {
  const digest = sha256(message);
  const encoded = new Bytes(modulusBytes);
  try {
    const paddingLength = modulusBytes - SHA256_DIGEST_INFO.length - digest.length - 3;
    encoded.push(0); encoded.push(1);
    for (let i = 0; i < paddingLength; i++) encoded.push(255);
    encoded.push(0);
    for (let i = 0; i < SHA256_DIGEST_INFO.length; i++) encoded.push(SHA256_DIGEST_INFO[i]);
    encoded.append(digest);
    return encoded;
  } catch (error) { wipe(encoded); throw error; }
  finally { wipe(digest); }
}
const invokeCopyInteger = foreign.indirect<(input: ptr, start: i32, end: i32, output: ptr, length: i32) => void>();
const invokeCopyExponent = foreign.indirect<(input: ptr, start: i32, end: i32, output: ptr, length: i32) => void>();
const invokeCompare = foreign.indirect<(a: ptr, b: ptr, length: i32) => i32>();
const invokeEqual = foreign.indirect<(a: ptr, b: ptr, aLength: i32, bLength: i32) => i32>();
const invokeNonzero = foreign.indirect<(a: ptr, length: i32) => i32>();
const invokeSubtract = foreign.indirect<(a: ptr, b: ptr, output: ptr, length: i32) => i32>();
const invokeAdd = foreign.indirect<(a: ptr, b: ptr, bLength: i32, length: i32) => i32>();
const invokeAddMasked = foreign.indirect<(a: ptr, b: ptr, bLength: i32, enabled: i32, length: i32) => void>();
const invokeMultiplyLong = foreign.indirect<(a: ptr, aLength: i32, b: ptr, bLength: i32, output: ptr, outputLength: i32) => void>();
const invokeReduceBytes = foreign.indirect<(input: ptr, inputLength: i32, modulus: ptr, output: ptr, scratch: ptr, length: i32) => void>();
const invokeReduceLimbs = foreign.indirect<(input: ptr, inputLength: i32, modulus: ptr, output: ptr, scratch: ptr, length: i32) => void>();
const invokeRadixSquared = foreign.indirect<(modulus: ptr, output: ptr, scratch: ptr, length: i32) => void>();
const invokeMinusTwo = foreign.indirect<(modulus: ptr, output: ptr, length: i32) => void>();
const invokeToBytes = foreign.indirect<(input: ptr, output: ptr, byteLength: i32) => void>();
const invokeVerifySignature = foreign.indirect<(
  signature: ptr, signatureLength: i32, modulus: ptr,
  recovered: ptr, representative: ptr, length: i32,
) => i32>();
const copyIntegerAddress = foreign.addressOf(copyIntegerRaw);
const copyExponentAddress = foreign.addressOf(copyExponentRaw);
const compareAddress = foreign.addressOf(compareRaw);
const equalAddress = foreign.addressOf(equalRaw);
const nonzeroAddress = foreign.addressOf(nonzeroRaw);
const subtractAddress = foreign.addressOf(subtractRaw);
const addAddress = foreign.addressOf(addRaw);
const addMaskedAddress = foreign.addressOf(addMaskedRaw);
const multiplyLongAddress = foreign.addressOf(multiplyLongRaw);
const reduceBytesAddress = foreign.addressOf(reduceBytesRaw);
const reduceLimbsAddress = foreign.addressOf(reduceLimbsRaw);
const radixSquaredAddress = foreign.addressOf(radixSquaredRaw);
const minusTwoAddress = foreign.addressOf(exponentMinusTwoRaw);
const toBytesAddress = foreign.addressOf(limbsToBytesRaw);
const verifySignatureAddress = foreign.addressOf(verifySignatureRaw);
const invokeIntegerBitLength = foreign.indirect<(input: ptr, start: i32, end: i32) => i32>();
const integerBitLengthAddress = foreign.addressOf(integerBitLengthRaw);

/** The slot size is public, derived from the modulus bit length. */
function slot(arena: Bytes, slotBytes: number, index: number): ptr {
  return mem.addr(arena.data) + slotBytes * index;
}
function ownedInteger(input: Bytes, span: IntegerSpan, limbs: number): Bytes {
  if (span.end - span.start > limbs * 2) throw new Error("RSA_SIGN_KEY_LIMIT");
  const owned = zeroBytes(limbs * 2, "erase");
  try {
    invokeCopyInteger(copyIntegerAddress, input.data, span.start, span.end, owned.data, limbs);
    return owned;
  } catch (error) { owned.close(); throw error; }
}
function ownedExponent(input: Bytes, span: IntegerSpan, bytes: number): Bytes {
  if (span.end - span.start < 1 || span.end - span.start > bytes || input.at(span.start) === 0) {
    throw new Error("RSA_SIGN_KEY_LIMIT");
  }
  const owned = zeroBytes(bytes, "erase");
  try {
    invokeCopyExponent(copyExponentAddress, input.data, span.start, span.end, owned.data, bytes);
    return owned;
  } catch (error) { owned.close(); throw error; }
}
function modMultiplyOwned(a: ptr, b: ptr, modulus: ptr, r2: ptr, output: ptr,
  first: ptr, second: ptr, product: ptr, one: ptr, workspace: ptr, length: number): void {
  invokeMontgomeryRaw(montgomeryRawAddress, a, r2, modulus, first, workspace, length);
  invokeMontgomeryRaw(montgomeryRawAddress, b, r2, modulus, second, workspace, length);
  invokeMontgomeryRaw(montgomeryRawAddress, first, second, modulus, product, workspace, length);
  invokeMontgomeryRaw(montgomeryRawAddress, product, one, modulus, output, workspace, length);
}
function randomResidueOwned(modulus: ptr, output: ptr, scratch: ptr, length: number,
  entropySource: (length: number) => Bytes): void {
  const byteLength = length * 2;
  const entropy = entropySource(byteLength);
  try {
    if (entropy.data === 0 || entropy.length !== byteLength || entropy.capacity < byteLength) {
      throw new Error("TLS_RANDOM_UNAVAILABLE");
    }
    invokeReduceBytes(reduceBytesAddress, entropy.data, byteLength, modulus, output, scratch, length);
    const nonzero = invokeNonzero(nonzeroAddress, output, length);
    mem.writeU16(output, 0, mem.readU16(output, 0) + (1 - nonzero));
  } finally { wipe(entropy); }
}

/** Owns all private CRT components in erase-on-release allocations.
 * The caller keeps ownership of PKCS#8 input and must close the key. */
export class RsaPrivateKeyCt {
  private modulus: Bytes | null = null;
  /** n big-endian without the sign byte (public): what a certificate's key is compared with. */
  private publicModulus: Bytes | null = null;
  private publicExponent: Bytes | null = null;
  private p: Bytes | null = null;
  private q: Bytes | null = null;
  private dP: Bytes | null = null;
  private dQ: Bytes | null = null;
  private qInv: Bytes | null = null;
  private pR2: Bytes | null = null;
  private qR2: Bytes | null = null;
  private nR2: Bytes | null = null;
  private nCount = 0;
  private pCount = 0;
  private qCount = 0;
  modulusBits = 0;
  modulusBytes = 0;
  private closed = false;
  private entropySource: (length: number) => Bytes;

  constructor(pkcs8: Bytes, entropySource: (length: number) => Bytes = randomBytes) {
    this.entropySource = entropySource;
    if (pkcs8.data === 0 || pkcs8.length < 512 || pkcs8.length > RSA_SIGN_KEY_LIMIT) throw new Error("RSA_SIGN_KEY_LIMIT");
    try {
      const outer = der(pkcs8, 0, pkcs8.length, 48);
      if (outer.end !== pkcs8.length) throw new Error("RSA_SIGN_DER");
      const version = integer(pkcs8, outer.content, outer.end);
      if (version.end - version.start !== 1 || pkcs8.at(version.start) !== 0) throw new Error("RSA_SIGN_VERSION");
      const algorithm = der(pkcs8, integerEnd(pkcs8, outer.content, outer.end), outer.end, 48);
      const oid = der(pkcs8, algorithm.content, algorithm.end, 6);
      if (oid.end - oid.content !== RSA_OID.length) throw new Error("RSA_SIGN_ALGORITHM");
      for (let i = 0; i < RSA_OID.length; i++) if (pkcs8.at(oid.content + i) !== RSA_OID[i]) throw new Error("RSA_SIGN_ALGORITHM");
      const parameters = der(pkcs8, oid.end, algorithm.end, 5);
      if (parameters.content !== parameters.end || parameters.end !== algorithm.end) throw new Error("RSA_SIGN_ALGORITHM");
      const octets = der(pkcs8, algorithm.end, outer.end, 4);
      if (octets.end !== outer.end) throw new Error("RSA_SIGN_DER");
      const privateKey = der(pkcs8, octets.content, octets.end, 48);
      if (privateKey.end !== octets.end) throw new Error("RSA_SIGN_DER");
      let offset = privateKey.content;
      const privateVersion = integer(pkcs8, offset, privateKey.end);
      if (privateVersion.end - privateVersion.start !== 1 || pkcs8.at(privateVersion.start) !== 0) throw new Error("RSA_SIGN_VERSION");
      offset = integerEnd(pkcs8, offset, privateKey.end);
      const n = integer(pkcs8, offset, privateKey.end); offset = integerEnd(pkcs8, offset, privateKey.end);
      const e = integer(pkcs8, offset, privateKey.end); offset = integerEnd(pkcs8, offset, privateKey.end);
      const d = integer(pkcs8, offset, privateKey.end); offset = integerEnd(pkcs8, offset, privateKey.end);
      const p = integer(pkcs8, offset, privateKey.end); offset = integerEnd(pkcs8, offset, privateKey.end);
      const q = integer(pkcs8, offset, privateKey.end); offset = integerEnd(pkcs8, offset, privateKey.end);
      const dP = integer(pkcs8, offset, privateKey.end); offset = integerEnd(pkcs8, offset, privateKey.end);
      const dQ = integer(pkcs8, offset, privateKey.end); offset = integerEnd(pkcs8, offset, privateKey.end);
      const qInv = integer(pkcs8, offset, privateKey.end); offset = integerEnd(pkcs8, offset, privateKey.end);
      if (offset !== privateKey.end) throw new Error("RSA_SIGN_MULTIPRIME_UNSUPPORTED");
      this.modulusBits = bitLength(pkcs8, n);
      this.modulusBytes = n.end - n.start;
      const pBits = bitLength(pkcs8, p); const qBits = bitLength(pkcs8, q);
      if (this.modulusBits < 2048 || this.modulusBits > 4096 ||
        pBits < 1024 || pBits > 2048 || qBits < 1024 || qBits > 2048 ||
        d.end - d.start > this.modulusBytes || pkcs8.at(n.end - 1) % 2 === 0 ||
        pkcs8.at(p.end - 1) % 2 === 0 || pkcs8.at(q.end - 1) % 2 === 0 ||
        pkcs8.at(d.start) === 0) throw new Error("RSA_SIGN_KEY_LIMIT");
      this.nCount = Math.ceil(this.modulusBits / 16);
      this.pCount = publicPrimeLimbCount(this.modulusBits);
      this.qCount = publicPrimeLimbCount(this.modulusBits);
      this.modulus = ownedInteger(pkcs8, n, this.nCount);
      this.publicModulus = copyBytes(pkcs8, n.start, n.end - n.start);
      this.publicExponent = ownedExponent(pkcs8, e, 8);
      this.p = ownedInteger(pkcs8, p, this.pCount);
      this.q = ownedInteger(pkcs8, q, this.qCount);
      this.dP = ownedExponent(pkcs8, dP, this.pCount * 2);
      this.dQ = ownedExponent(pkcs8, dQ, this.qCount * 2);
      this.qInv = ownedInteger(pkcs8, qInv, this.pCount);
      this.pR2 = zeroBytes(this.pCount * 2, "erase");
      this.qR2 = zeroBytes(this.qCount * 2, "erase");
      this.nR2 = zeroBytes(this.nCount * 2, "erase");
      if (pkcs8.at(e.end - 1) % 2 === 0 || (e.end - e.start === 1 && pkcs8.at(e.start) < 3)) {
        throw new Error("RSA_SIGN_KEY_LIMIT");
      }
      const slotBytes = Math.max(this.nCount + 2, this.pCount + this.qCount + 1) * 2;
      const workspaceOffset = slotBytes * 8;
      const validation = zeroBytes(workspaceOffset + this.nCount * 4 + 4, "erase");
      try {
        const base = mem.addr(validation.data);
        const product = base;
        const qModuloP = base + slotBytes;
        const inverseCheck = base + slotBytes * 2;
        const first = base + slotBytes * 3;
        const second = base + slotBytes * 4;
        const multiplied = base + slotBytes * 5;
        const one = base + slotBytes * 6;
        const scratch = base + slotBytes * 7;
        const workspace = base + workspaceOffset;
        mem.writeU16(one, 0, 1);
        invokeRadixSquared(radixSquaredAddress, this.p.data, this.pR2.data, scratch, this.pCount);
        invokeRadixSquared(radixSquaredAddress, this.q.data, this.qR2.data, scratch, this.qCount);
        invokeRadixSquared(radixSquaredAddress, this.modulus.data, this.nR2.data, scratch, this.nCount);
        if (invokeCompare(compareAddress, this.qInv.data, this.p.data, this.pCount) >= 0) {
          throw new Error("RSA_SIGN_KEY_LIMIT");
        }
        const productLength = this.pCount + this.qCount + 1;
        invokeMultiplyLong(multiplyLongAddress, this.p.data, this.pCount, this.q.data, this.qCount,
          product, productLength);
        if (invokeEqual(equalAddress, product, this.modulus.data, productLength, this.nCount) !== 1) {
          throw new Error("RSA_SIGN_KEY_MISMATCH");
        }
        invokeReduceLimbs(reduceLimbsAddress, this.q.data, this.qCount, this.p.data,
          qModuloP, scratch, this.pCount);
        modMultiplyOwned(qModuloP, this.qInv.data, this.p.data, this.pR2.data, inverseCheck,
          first, second, multiplied, one, workspace, this.pCount);
        if (invokeEqual(equalAddress, inverseCheck, one, this.pCount, this.pCount) !== 1) {
          throw new Error("RSA_SIGN_KEY_MISMATCH");
        }
      } finally { validation.close(); }
    } catch (error) { this.close(); throw error; }
  }

  signPssSha256(message: Bytes, salt: Bytes): Bytes {
    if (this.closed) throw new Error("RSA_SIGN_CLOSED");
    if (message.data === 0 || salt.data === 0 || salt.length !== RSA_PSS_SALT_LENGTH) throw new Error("RSA_SIGN_SALT_LENGTH");
    return this.signEncoded(encodedPss(message, salt, this.modulusBits, this.modulusBytes));
  }

  /** RSASSA-PKCS1-v1_5 with SHA-256 (RS256): deterministic. */
  signPkcs1v15Sha256(message: Bytes): Bytes {
    if (this.closed) throw new Error("RSA_SIGN_CLOSED");
    return this.signEncoded(encodedPkcs1v15(message, this.modulusBytes));
  }

  /** The private operation over an encoded message below the modulus, blinded and checked with the public one. Wipes `encoded`. */
  private signEncoded(encoded: Bytes): Bytes {
    let arena: Bytes | null = null;
    try {
      const slotBytes = Math.max(this.nCount + 2, this.pCount + this.qCount + 1) * 2;
      const workspaceOffset = slotBytes * 28;
      const powOffset = workspaceOffset + this.nCount * 4 + 4;
      // modPowRaw's windowed arena (rsa-montgomery-raw.ts): length*42+4 bytes.
      arena = zeroBytes(powOffset + this.nCount * 42 + 4, "erase");
      const representative = slot(arena, slotBytes, 0);
      const baseP = slot(arena, slotBytes, 1); const baseQ = slot(arena, slotBytes, 2);
      const randomP = slot(arena, slotBytes, 3); const randomQ = slot(arena, slotBytes, 4);
      const randomPowerP = slot(arena, slotBytes, 5); const randomPowerQ = slot(arena, slotBytes, 6);
      const blindedP = slot(arena, slotBytes, 7); const blindedQ = slot(arena, slotBytes, 8);
      const inverseExponentP = slot(arena, slotBytes, 9); const inverseExponentQ = slot(arena, slotBytes, 10);
      const inverseP = slot(arena, slotBytes, 11); const inverseQ = slot(arena, slotBytes, 12);
      const blindedSignatureP = slot(arena, slotBytes, 13); const blindedSignatureQ = slot(arena, slotBytes, 14);
      const s1 = slot(arena, slotBytes, 15); const s2 = slot(arena, slotBytes, 16);
      const s2ModP = slot(arena, slotBytes, 17); const difference = slot(arena, slotBytes, 18);
      const h = slot(arena, slotBytes, 19); const signatureLong = slot(arena, slotBytes, 20);
      const narrowed = slot(arena, slotBytes, 21); const recovered = slot(arena, slotBytes, 22);
      const first = slot(arena, slotBytes, 23); const second = slot(arena, slotBytes, 24);
      const product = slot(arena, slotBytes, 25); const one = slot(arena, slotBytes, 26);
      const scratch = slot(arena, slotBytes, 27);
      const workspace = mem.addr(arena.data) + workspaceOffset;
      const powArena = mem.addr(arena.data) + powOffset;
      mem.writeU16(one, 0, 1);
      const p = this.p!.data; const q = this.q!.data; const n = this.modulus!.data;
      const pR2 = this.pR2!.data; const qR2 = this.qR2!.data; const nR2 = this.nR2!.data;
      const exponent = this.publicExponent!.data; const exponentLength = this.publicExponent!.length;
      invokeCopyInteger(copyIntegerAddress, encoded.data, 0, encoded.length, representative, this.nCount);
      // PSS uses emBits = modulusBits-1 and PKCS#1 v1.5 starts with a zero byte: representative < modulus by construction.
      invokeReduceBytes(reduceBytesAddress, encoded.data, encoded.length, p, baseP, scratch, this.pCount);
      invokeReduceBytes(reduceBytesAddress, encoded.data, encoded.length, q, baseQ, scratch, this.qCount);
      randomResidueOwned(p, randomP, scratch, this.pCount, this.entropySource);
      randomResidueOwned(q, randomQ, scratch, this.qCount, this.entropySource);
      invokeModPowRaw(modPowRawAddress, randomP, exponent, exponentLength, p, pR2,
        randomPowerP, powArena, this.pCount);
      invokeModPowRaw(modPowRawAddress, randomQ, exponent, exponentLength, q, qR2,
        randomPowerQ, powArena, this.qCount);
      modMultiplyOwned(baseP, randomPowerP, p, pR2, blindedP,
        first, second, product, one, workspace, this.pCount);
      modMultiplyOwned(baseQ, randomPowerQ, q, qR2, blindedQ,
        first, second, product, one, workspace, this.qCount);
      invokeMinusTwo(minusTwoAddress, p, inverseExponentP, this.pCount);
      invokeMinusTwo(minusTwoAddress, q, inverseExponentQ, this.qCount);
      invokeModPowRaw(modPowRawAddress, randomP, inverseExponentP, this.pCount * 2, p, pR2,
        inverseP, powArena, this.pCount);
      invokeModPowRaw(modPowRawAddress, randomQ, inverseExponentQ, this.qCount * 2, q, qR2,
        inverseQ, powArena, this.qCount);
      invokeModPowRaw(modPowRawAddress, blindedP, this.dP!.data, this.dP!.length, p, pR2,
        blindedSignatureP, powArena, this.pCount);
      invokeModPowRaw(modPowRawAddress, blindedQ, this.dQ!.data, this.dQ!.length, q, qR2,
        blindedSignatureQ, powArena, this.qCount);
      modMultiplyOwned(blindedSignatureP, inverseP, p, pR2, s1,
        first, second, product, one, workspace, this.pCount);
      modMultiplyOwned(blindedSignatureQ, inverseQ, q, qR2, s2,
        first, second, product, one, workspace, this.qCount);
      invokeReduceLimbs(reduceLimbsAddress, s2, this.qCount, p, s2ModP, scratch, this.pCount);
      const borrow = invokeSubtract(subtractAddress, s1, s2ModP, difference, this.pCount);
      invokeAddMasked(addMaskedAddress, difference, p, this.pCount, borrow, this.pCount);
      modMultiplyOwned(difference, this.qInv!.data, p, pR2, h,
        first, second, product, one, workspace, this.pCount);
      const productLength = this.pCount + this.qCount + 1;
      invokeMultiplyLong(multiplyLongAddress, q, this.qCount, h, this.pCount,
        signatureLong, productLength);
      invokeAdd(addAddress, signatureLong, s2, this.qCount, productLength);
      mem.copy(narrowed, signatureLong, this.nCount * 2);
      invokeModPowRaw(modPowRawAddress, narrowed, exponent, exponentLength, n, nR2,
        recovered, powArena, this.nCount);
      if (invokeVerifySignature(verifySignatureAddress, signatureLong, productLength,
        n, recovered, representative, this.nCount) !== 0) throw new Error("RSA_SIGN_KEY_MISMATCH");
      const signature = zeroBytes(this.modulusBytes);
      try {
        invokeToBytes(toBytesAddress, narrowed, signature.data, this.modulusBytes);
        return signature;
      } catch (error) { wipe(signature); throw error; }
    } finally { arena?.close(); wipe(encoded); }
  }

  /** OpenSSL's X509_check_private_key for RSA: the certificate's modulus (big-endian, no sign byte) is this key's. */
  matchesModulus(modulus: Bytes): boolean {
    const own = this.publicModulus;
    if (this.closed || own === null || modulus.length !== own.length) return false;
    for (let index = 0; index < own.length; index++) if (own.at(index) !== modulus.at(index)) return false;
    return true;
  }

  close(): void {
    this.modulus?.close(); this.publicModulus?.close(); this.publicExponent?.close(); this.p?.close(); this.q?.close();
    this.dP?.close(); this.dQ?.close(); this.qInv?.close();
    this.pR2?.close(); this.qR2?.close(); this.nR2?.close();
    this.closed = true;
  }
}
