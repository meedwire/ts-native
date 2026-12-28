/** Bounded X.509 DER inspection. Parsing never authenticates a certificate. */
import "native:string";
import { stringFromByte } from "native:string";
import { Bytes } from "../bytes";
import { copyBytes, wipe } from "./crypto";

export const X509_CERTIFICATE_LIMIT = 65536;
const OID_RSA = [42, 134, 72, 134, 247, 13, 1, 1, 1];
const OID_EC = [42, 134, 72, 206, 61, 2, 1];
const OID_P256 = [42, 134, 72, 206, 61, 3, 1, 7];
const OID_P384 = [43, 129, 4, 0, 34];
const OID_P521 = [43, 129, 4, 0, 35];
const OID_SAN = [85, 29, 17];
const OID_BASIC_CONSTRAINTS = [85, 29, 19];
const OID_KEY_USAGE = [85, 29, 15];
const OID_EXTENDED_KEY_USAGE = [85, 29, 37];
const OID_SERVER_AUTH = [43, 6, 1, 5, 5, 7, 3, 1];
const OID_CLIENT_AUTH = [43, 6, 1, 5, 5, 7, 3, 2];

type DerSpan = { tag: number; start: number; content: number; end: number };
function span(bytes: Bytes, start: number, limit: number): DerSpan {
  if (start < 0 || start + 2 > limit || limit > bytes.length) throw new Error("X509_DER_TRUNCATED");
  const tag = bytes.at(start);
  if (tag === 0 || (tag & 31) === 31) throw new Error("X509_DER_TAG");
  const first = bytes.at(start + 1);
  let length = first; let content = start + 2;
  if (first >= 128) {
    const octets = first & 127;
    if (octets < 1 || octets > 3 || content + octets > limit || bytes.at(content) === 0) throw new Error("X509_DER_LENGTH");
    length = 0;
    for (let i = 0; i < octets; i++) length = length * 256 + bytes.at(content + i);
    if (length < 128) throw new Error("X509_DER_LENGTH");
    content = content + octets;
  }
  if (length > limit - content) throw new Error("X509_DER_TRUNCATED");
  return { tag, start, content, end: content + length };
}
function expect(bytes: Bytes, start: number, limit: number, tag: number): DerSpan {
  const value = span(bytes, start, limit);
  if (value.tag !== tag) throw new Error("X509_DER_TAG");
  return value;
}
function same(bytes: Bytes, value: DerSpan, oid: number[]): boolean {
  if (value.tag !== 6 || value.end - value.content !== oid.length) return false;
  for (let i = 0; i < oid.length; i++) if (bytes.at(value.content + i) !== oid[i]) return false;
  return true;
}
function equalRange(bytes: Bytes, a: DerSpan, b: DerSpan): boolean {
  if (a.end - a.start !== b.end - b.start) return false;
  for (let i = 0; i < a.end - a.start; i++) if (bytes.at(a.start + i) !== bytes.at(b.start + i)) return false;
  return true;
}
function integer(bytes: Bytes, value: DerSpan, max: number): void {
  const length = value.end - value.content;
  if (value.tag !== 2 || length < 1 || length > max || (bytes.at(value.content) & 128) !== 0) throw new Error("X509_INTEGER");
  if (length > 1 && bytes.at(value.content) === 0 && (bytes.at(value.content + 1) & 128) === 0) throw new Error("X509_INTEGER");
}
/** Certificates that systems trust have a negative one, and who reads them is to take it (RFC 5280, 4.1.2.2). */
function serialNumber(bytes: Bytes, value: DerSpan): void {
  const length = value.end - value.content;
  if (value.tag !== 2 || length < 1 || length > 20) throw new Error("X509_INTEGER");
  const second = length > 1 ? bytes.at(value.content + 1) & 128 : -1;
  if ((bytes.at(value.content) === 0 && second === 0) || (bytes.at(value.content) === 255 && second === 128)) throw new Error("X509_INTEGER");
}
function oid(bytes: Bytes, value: DerSpan): void {
  if (value.tag !== 6 || value.content === value.end) throw new Error("X509_OID");
  let first = true;
  for (let i = value.content; i < value.end; i++) {
    const byte = bytes.at(i);
    if (first && byte === 128) throw new Error("X509_OID");
    first = (byte & 128) === 0;
  }
  if (!first) throw new Error("X509_OID");
}
function name(bytes: Bytes, value: DerSpan): void {
  if (value.tag !== 48) throw new Error("X509_NAME");
  let pos = value.content; let sets = 0;
  while (pos < value.end) {
    const set = expect(bytes, pos, value.end, 49); pos = set.end; sets++;
    if (sets > 32 || set.content === set.end) throw new Error("X509_NAME");
    let attribute = set.content; let count = 0;
    while (attribute < set.end) {
      const pair = expect(bytes, attribute, set.end, 48); attribute = pair.end; count++;
      if (count > 16) throw new Error("X509_NAME");
      const type = expect(bytes, pair.content, pair.end, 6); oid(bytes, type);
      const valueSpan = span(bytes, type.end, pair.end);
      if (valueSpan.end !== pair.end) throw new Error("X509_NAME");
    }
  }
}
function decimal(bytes: Bytes, start: number, count: number): number {
  let value = 0;
  for (let i = 0; i < count; i++) {
    const digit = bytes.at(start + i) - 48;
    if (digit < 0 || digit > 9) throw new Error("X509_TIME");
    value = value * 10 + digit;
  }
  return value;
}
function leap(year: number): boolean { return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0); }
function daysInMonth(year: number, month: number): number {
  if (month === 2) return leap(year) ? 29 : 28;
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30;
  return 31;
}
function daysFromCivil(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yearOfEra = y - era * 400;
  const marchMonth = month > 2 ? month - 3 : month + 9;
  const dayOfYear = Math.floor((153 * marchMonth + 2) / 5) + day - 1;
  const yearOfEraDays = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146097 + yearOfEraDays - 719468;
}
/** `lenient`: a GeneralizedTime before 2050 (RFC 5280 wants UTCTime there) is read, as OpenSSL does. */
function validityTime(bytes: Bytes, value: DerSpan, lenient: boolean = false): number {
  const generalized = value.tag === 24;
  if (!generalized && value.tag !== 23) throw new Error("X509_TIME");
  if (value.end - value.content !== (generalized ? 15 : 13) || bytes.at(value.end - 1) !== 90) throw new Error("X509_TIME");
  let pos = value.content;
  let year = decimal(bytes, pos, generalized ? 4 : 2); pos = pos + (generalized ? 4 : 2);
  if (!generalized) year = year >= 50 ? year + 1900 : year + 2000;
  if (generalized && year < 2050 && !lenient) throw new Error("X509_TIME");
  const month = decimal(bytes, pos, 2); pos = pos + 2;
  const day = decimal(bytes, pos, 2); pos = pos + 2;
  const hour = decimal(bytes, pos, 2); pos = pos + 2;
  const minute = decimal(bytes, pos, 2); pos = pos + 2;
  const second = decimal(bytes, pos, 2);
  if (year < 1950 || year > 9999 || month < 1 || month > 12 || day < 1 ||
    day > daysInMonth(year, month) || hour > 23 || minute > 59 || second > 59) throw new Error("X509_TIME");
  return (daysFromCivil(year, month, day) * 86400 + hour * 3600 + minute * 60 + second) * 1000;
}
function lowerAscii(value: string): string {
  let result = "";
  for (let i = 0; i < value.byteLength; i++) {
    const c = value.byteAt(i);
    if (c > 127) return "";
    result = result + stringFromByte(c >= 65 && c <= 90 ? c + 32 : c);
  }
  return result;
}
function validDnsName(value: string, wildcard: boolean): boolean {
  if (value.byteLength < 1 || value.byteLength > 253) return false;
  let labelStart = 0; let labels = 0;
  for (let i = 0; i <= value.byteLength; i++) {
    if (i !== value.byteLength && value.byteAt(i) !== 46) continue;
    const length = i - labelStart;
    if (length < 1 || length > 63) return false;
    if (wildcard && labels === 0 && length === 1 && value.byteAt(labelStart) === 42) {
      // A wildcard consumes exactly one entire leftmost DNS label.
    } else {
      for (let j = labelStart; j < i; j++) {
        const c = value.byteAt(j);
        if (!((c >= 97 && c <= 122) || (c >= 48 && c <= 57) ||
          (c === 45 && j > labelStart && j + 1 < i))) return false;
      }
    }
    labels++; labelStart = i + 1;
  }
  return labels >= (value.byteAt(0) === 42 ? 3 : 1) && (wildcard || value.byteAt(0) !== 42);
}

export class ParsedX509Certificate {
  der: Bytes;
  tbs: DerSpan;
  serial: DerSpan;
  issuer: DerSpan;
  subject: DerSpan;
  spki: DerSpan;
  publicKey: DerSpan;
  /** The RSA modulus INTEGER of the key (tag 0 for an EC key). */
  rsaModulus: DerSpan;
  signature: DerSpan;
  signatureAlgorithm: DerSpan;
  /** 0 is version 1 (no extensions), 2 is version 3. */
  version: number;
  notBeforeMs: number;
  notAfterMs: number;
  keyType: string;
  dnsNames: string[];
  ipAddresses: number[][];
  isCa: boolean;
  keyUsage: number;
  ekuServerAuth: boolean;
  /** True without an extendedKeyUsage extension, else whether it lists clientAuth. */
  ekuClientAuth: boolean;
  sanCritical: boolean;
  /**
   * Inspection only (crypto.X509Certificate): a SAN entry that is no valid
   * name or address is skipped instead of rejected, any key algorithm and
   * unknown critical extensions are accepted. TLS never parses this way.
   */
  lenient: boolean;

  constructor(source: Bytes, lenient: boolean = false) {
    if (source.data === 0 || source.length < 32 || source.length > X509_CERTIFICATE_LIMIT) throw new Error("X509_CERTIFICATE_LIMIT");
    this.der = copyBytes(source);
    const empty: DerSpan = { tag: 0, start: 0, content: 0, end: 0 };
    this.tbs = empty; this.serial = empty; this.issuer = empty; this.subject = empty; this.spki = empty;
    this.publicKey = empty; this.rsaModulus = empty; this.signature = empty; this.signatureAlgorithm = empty;
    this.version = 0; this.notBeforeMs = 0; this.notAfterMs = 0; this.keyType = "";
    this.dnsNames = []; this.ipAddresses = [];
    this.isCa = false; this.keyUsage = -1; this.ekuServerAuth = true; this.ekuClientAuth = true; this.sanCritical = false;
    this.lenient = lenient;
    try { parseCertificate(this); } catch (error) { this.close(); throw error; }
  }
  tbsDer(): Bytes { return copySpan(this.der, this.tbs); }
  issuerDer(): Bytes { return copySpan(this.der, this.issuer); }
  subjectDer(): Bytes { return copySpan(this.der, this.subject); }
  spkiDer(): Bytes { return copySpan(this.der, this.spki); }
  /** The RSA modulus big-endian without its sign byte; null for another key type. */
  rsaModulusBytes(): Bytes | null {
    const value = this.rsaModulus;
    if (value.tag !== 2) return null;
    const start = value.end - value.content > 1 && this.der.at(value.content) === 0 ? value.content + 1 : value.content;
    return copyBytes(this.der, start, value.end - start);
  }
  publicKeyBits(): Bytes { return copyBytes(this.der, this.publicKey.content + 1, this.publicKey.end - this.publicKey.content - 1); }
  signatureBytes(): Bytes { return copyBytes(this.der, this.signature.content + 1, this.signature.end - this.signature.content - 1); }
  signatureAlgorithmOid(): Bytes {
    const value = expect(this.der, this.signatureAlgorithm.content, this.signatureAlgorithm.end, 6);
    return copyBytes(this.der, value.content, value.end - value.content);
  }
  close(): void { wipe(this.der); this.dnsNames = []; this.ipAddresses = []; }
}
function copySpan(bytes: Bytes, value: DerSpan): Bytes { return copyBytes(bytes, value.start, value.end - value.start); }
export function parseX509Certificate(source: Bytes, lenient: boolean = false): ParsedX509Certificate { return new ParsedX509Certificate(source, lenient); }

/** "" for a curve no signature here is checked with. */
function ecKeyType(bytes: Bytes, curve: DerSpan): string {
  return same(bytes, curve, OID_P256) ? "ec-p256" : same(bytes, curve, OID_P384) ? "ec-p384" : same(bytes, curve, OID_P521) ? "ec-p521" : "";
}
function parseSpki(cert: ParsedX509Certificate): void {
  const bytes = cert.der; const spki = cert.spki;
  const algorithm = expect(bytes, spki.content, spki.end, 48);
  const key = expect(bytes, algorithm.end, spki.end, 3);
  if (key.end !== spki.end || key.content === key.end || bytes.at(key.content) !== 0) throw new Error("X509_SPKI");
  cert.publicKey = key;
  const type = expect(bytes, algorithm.content, algorithm.end, 6); oid(bytes, type);
  const parameters = span(bytes, type.end, algorithm.end);
  if (parameters.end !== algorithm.end) throw new Error("X509_SPKI");
  if (same(bytes, type, OID_RSA)) {
    if (parameters.tag !== 5 || parameters.content !== parameters.end) throw new Error("X509_SPKI");
    const encoded = expect(bytes, key.content + 1, key.end, 48);
    if (encoded.end !== key.end) throw new Error("X509_SPKI");
    const modulus = expect(bytes, encoded.content, encoded.end, 2); integer(bytes, modulus, 513);
    cert.rsaModulus = modulus;
    const exponent = expect(bytes, modulus.end, encoded.end, 2); integer(bytes, exponent, 8);
    if (exponent.end !== encoded.end) throw new Error("X509_SPKI");
    cert.keyType = "rsa";
  } else if (same(bytes, type, OID_EC) && ecKeyType(bytes, parameters) !== "") {
    cert.keyType = ecKeyType(bytes, parameters);
    // An uncompressed point: 4, then the two coordinates.
    const coordinate = cert.keyType === "ec-p256" ? 32 : cert.keyType === "ec-p384" ? 48 : 66;
    if (key.end - key.content !== 2 + 2 * coordinate || bytes.at(key.content + 1) !== 4) throw new Error("X509_SPKI");
  } else if (!cert.lenient) throw new Error(same(bytes, type, OID_EC) ? "X509_SPKI" : "X509_SPKI_UNSUPPORTED");
}
function parseSan(cert: ParsedX509Certificate, value: DerSpan): void {
  const bytes = cert.der;
  const sequence = expect(bytes, value.content, value.end, 48);
  if (sequence.end !== value.end || sequence.content === sequence.end) throw new Error("X509_SAN");
  let pos = sequence.content; let count = 0;
  while (pos < sequence.end) {
    const entry = span(bytes, pos, sequence.end); pos = entry.end; count++;
    if (count > 1024) throw new Error("X509_SAN_LIMIT");
    if (entry.tag === 130) {
      const text = lowerAscii(bytes.ascii(entry.content, entry.end));
      // A name no host can have (an underscore, "*.localhost") authenticates nothing; it does not spoil the others.
      if (validDnsName(text, true)) cert.dnsNames.push(text);
    } else if (entry.tag === 135) {
      if (entry.end - entry.content !== 4 && entry.end - entry.content !== 16) {
        if (cert.lenient) continue;
        throw new Error("X509_SAN_IP");
      }
      const address: number[] = [];
      for (let i = entry.content; i < entry.end; i++) address.push(bytes.at(i));
      cert.ipAddresses.push(address);
    }
  }
}
function parseExtensions(cert: ParsedX509Certificate, wrapper: DerSpan): void {
  const bytes = cert.der;
  const sequence = expect(bytes, wrapper.content, wrapper.end, 48);
  if (sequence.end !== wrapper.end) throw new Error("X509_EXTENSIONS");
  let pos = sequence.content; const seen: string[] = [];
  while (pos < sequence.end) {
    const extension = expect(bytes, pos, sequence.end, 48); pos = extension.end;
    if (seen.length >= 64) throw new Error("X509_EXTENSION_LIMIT");
    const type = expect(bytes, extension.content, extension.end, 6); oid(bytes, type);
    let id = "";
    for (let i = type.content; i < type.end; i++) id = id + stringFromByte(bytes.at(i));
    for (let i = 0; i < seen.length; i++) if (seen[i] === id) throw new Error("X509_DUPLICATE_EXTENSION");
    seen.push(id);
    let cursor = type.end; let critical = false;
    if (bytes.at(cursor) === 1) {
      const flag = expect(bytes, cursor, extension.end, 1);
      if (flag.end - flag.content !== 1 || bytes.at(flag.content) !== 255) throw new Error("X509_EXTENSION_CRITICAL");
      critical = true; cursor = flag.end;
    }
    const payload = expect(bytes, cursor, extension.end, 4);
    if (payload.end !== extension.end) throw new Error("X509_EXTENSIONS");
    if (same(bytes, type, OID_SAN)) { cert.sanCritical = critical; parseSan(cert, payload); }
    else if (same(bytes, type, OID_BASIC_CONSTRAINTS)) {
      const content = expect(bytes, payload.content, payload.end, 48);
      if (content.end !== payload.end) throw new Error("X509_BASIC_CONSTRAINTS");
      let p = content.content;
      if (p < content.end && bytes.at(p) === 1) {
        const isCa = expect(bytes, p, content.end, 1);
        if (isCa.end - isCa.content !== 1 || bytes.at(isCa.content) !== 255) throw new Error("X509_BASIC_CONSTRAINTS");
        cert.isCa = true; p = isCa.end;
      }
      if (p < content.end) { const path = expect(bytes, p, content.end, 2); integer(bytes, path, 3); p = path.end; }
      if (p !== content.end) throw new Error("X509_BASIC_CONSTRAINTS");
    } else if (same(bytes, type, OID_KEY_USAGE)) {
      const usage = expect(bytes, payload.content, payload.end, 3);
      if (usage.end !== payload.end || usage.end - usage.content < 2 || usage.end - usage.content > 3) throw new Error("X509_KEY_USAGE");
      const unused = bytes.at(usage.content);
      if (unused > 7 || (bytes.at(usage.end - 1) & ((1 << unused) - 1)) !== 0) throw new Error("X509_KEY_USAGE");
      cert.keyUsage = bytes.at(usage.content + 1) * 256 + (usage.end - usage.content === 3 ? bytes.at(usage.content + 2) : 0);
    } else if (same(bytes, type, OID_EXTENDED_KEY_USAGE)) {
      const usage = expect(bytes, payload.content, payload.end, 48);
      if (usage.end !== payload.end || usage.content === usage.end) throw new Error("X509_EKU");
      cert.ekuServerAuth = false; cert.ekuClientAuth = false; let p = usage.content;
      while (p < usage.end) { const item = expect(bytes, p, usage.end, 6); oid(bytes, item); if (same(bytes, item, OID_SERVER_AUTH)) cert.ekuServerAuth = true; if (same(bytes, item, OID_CLIENT_AUTH)) cert.ekuClientAuth = true; p = item.end; }
    } else if (critical && !cert.lenient) throw new Error("X509_UNKNOWN_CRITICAL_EXTENSION");
  }
}
function parseCertificate(cert: ParsedX509Certificate): void {
  const bytes = cert.der;
  const certificate = expect(bytes, 0, bytes.length, 48);
  if (certificate.end !== bytes.length) throw new Error("X509_TRAILING_DER");
  const tbs = expect(bytes, certificate.content, certificate.end, 48); cert.tbs = tbs;
  const algorithm = expect(bytes, tbs.end, certificate.end, 48); cert.signatureAlgorithm = algorithm;
  const signature = expect(bytes, algorithm.end, certificate.end, 3); cert.signature = signature;
  if (signature.end !== certificate.end || signature.end - signature.content < 2 || bytes.at(signature.content) !== 0) throw new Error("X509_SIGNATURE");
  const algorithmOid = expect(bytes, algorithm.content, algorithm.end, 6); oid(bytes, algorithmOid);
  if (algorithmOid.end < algorithm.end) { const parameter = span(bytes, algorithmOid.end, algorithm.end); if (parameter.end !== algorithm.end) throw new Error("X509_SIGNATURE"); }
  let pos = tbs.content;
  // version [0] EXPLICIT DEFAULT v1 (RFC 5280): absent is v1; v1 and v2 have no extensions.
  let versionNumber = 0;
  if (pos < tbs.end && bytes.at(pos) === 160) {
    const version = expect(bytes, pos, tbs.end, 160); pos = version.end;
    const number = expect(bytes, version.content, version.end, 2);
    if (number.end !== version.end || number.end - number.content !== 1 || bytes.at(number.content) > 2) throw new Error("X509_VERSION");
    versionNumber = bytes.at(number.content);
    cert.version = versionNumber;
  }
  const serial = expect(bytes, pos, tbs.end, 2); serialNumber(bytes, serial); pos = serial.end; cert.serial = serial;
  const innerAlgorithm = expect(bytes, pos, tbs.end, 48); pos = innerAlgorithm.end;
  if (!equalRange(bytes, algorithm, innerAlgorithm)) throw new Error("X509_SIGNATURE_ALGORITHM");
  cert.issuer = expect(bytes, pos, tbs.end, 48); name(bytes, cert.issuer); pos = cert.issuer.end;
  if (cert.issuer.content === cert.issuer.end) throw new Error("X509_ISSUER");
  const validity = expect(bytes, pos, tbs.end, 48); pos = validity.end;
  const before = span(bytes, validity.content, validity.end);
  const after = span(bytes, before.end, validity.end);
  if (after.end !== validity.end) throw new Error("X509_TIME");
  cert.notBeforeMs = validityTime(bytes, before, cert.lenient); cert.notAfterMs = validityTime(bytes, after, cert.lenient);
  if (cert.notBeforeMs > cert.notAfterMs) throw new Error("X509_TIME_ORDER");
  cert.subject = expect(bytes, pos, tbs.end, 48); name(bytes, cert.subject); pos = cert.subject.end;
  cert.spki = expect(bytes, pos, tbs.end, 48); parseSpki(cert); pos = cert.spki.end;
  // issuerUniqueID [1] and subjectUniqueID [2] (v2 and v3), skipped.
  if (versionNumber >= 1 && pos < tbs.end && (bytes.at(pos) === 129 || bytes.at(pos) === 161)) pos = span(bytes, pos, tbs.end).end;
  if (versionNumber >= 1 && pos < tbs.end && (bytes.at(pos) === 130 || bytes.at(pos) === 162)) pos = span(bytes, pos, tbs.end).end;
  if (pos < tbs.end) {
    if (versionNumber !== 2) throw new Error("X509_VERSION");
    const extensions = expect(bytes, pos, tbs.end, 163); parseExtensions(cert, extensions); pos = extensions.end;
  }
  if (pos !== tbs.end || (cert.subject.content === cert.subject.end && !cert.sanCritical)) throw new Error("X509_TBS_STRUCTURE");
}

/** Inclusive validity bounds; DER times are encoded at whole-second precision. */
export function x509ValidAt(cert: ParsedX509Certificate, nowMs: number): boolean {
  if (cert.der.data === 0 || nowMs !== nowMs || nowMs === 1 / 0 || nowMs === -1 / 0) return false;
  return nowMs >= cert.notBeforeMs && nowMs <= cert.notAfterMs;
}
export function parseIpv4(text: string): number[] | null {
  const octets: number[] = [];
  let pos = 0;
  while (pos < text.byteLength) {
    let value = 0; let digits = 0;
    const start = pos;
    while (pos < text.byteLength && text.byteAt(pos) !== 46) {
      const digit = text.byteAt(pos) - 48;
      if (digit < 0 || digit > 9 || digits === 3) return null;
      value = value * 10 + digit; pos++; digits++;
    }
    if (digits === 0 || value > 255 || (digits > 1 && text.byteAt(start) === 48)) return null;
    octets.push(value);
    if (pos < text.byteLength) pos++;
    if (octets.length > 4 || pos === text.byteLength && text.byteAt(text.byteLength - 1) === 46) return null;
  }
  return octets.length === 4 ? octets : null;
}
function hexDigit(c: number): number {
  if (c >= 48 && c <= 57) return c - 48;
  if (c >= 65 && c <= 70) return c - 55;
  if (c >= 97 && c <= 102) return c - 87;
  return -1;
}
export function parseIpv6(text: string): number[] | null {
  let value = text;
  if (value.byteLength >= 2 && value.byteAt(0) === 91 && value.byteAt(value.byteLength - 1) === 93) value = value.byteSlice(1, value.byteLength - 1);
  const groups: number[] = [];
  let compressed = -1; let pos = 0;
  if (value.byteLength < 2 || value.byteIndexOf(":") < 0) return null;
  if (value.byteAt(0) === 58) {
    if (value.byteAt(1) !== 58) return null;
    compressed = 0; pos = 2;
  }
  while (pos < value.byteLength) {
    const start = pos;
    while (pos < value.byteLength && value.byteAt(pos) !== 58) pos++;
    const part = value.byteSlice(start, pos);
    if (part.byteLength < 1) return null;
    if (part.byteIndexOf(".") >= 0) {
      if (pos !== value.byteLength) return null;
      const ipv4 = parseIpv4(part); if (ipv4 === null) return null;
      groups.push(ipv4[0] * 256 + ipv4[1]); groups.push(ipv4[2] * 256 + ipv4[3]);
    } else {
      if (part.byteLength > 4) return null;
      let group = 0;
      for (let i = 0; i < part.byteLength; i++) { const digit = hexDigit(part.byteAt(i)); if (digit < 0) return null; group = group * 16 + digit; }
      groups.push(group);
    }
    if (groups.length > 8) return null;
    if (pos < value.byteLength) {
      pos++;
      if (pos < value.byteLength && value.byteAt(pos) === 58) {
        if (compressed !== -1) return null;
        compressed = groups.length; pos++;
      } else if (pos === value.byteLength) return null;
    }
  }
  if (compressed !== -1) {
    const missing = 8 - groups.length;
    if (missing < 1) return null;
    for (let i = 0; i < missing; i++) groups.splice(compressed, 0, 0);
  }
  if (groups.length !== 8) return null;
  const octets: number[] = [];
  for (let i = 0; i < 8; i++) { octets.push(groups[i] >>> 8); octets.push(groups[i] & 255); }
  return octets;
}
function sameIp(left: number[], right: number[]): boolean {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return false;
  return true;
}
/** A reference IP is authenticated only by an iPAddress SAN, never by dNSName. */
export function isIpAddressLiteral(hostname: string): boolean {
  return parseIpv4(hostname) !== null || parseIpv6(hostname) !== null;
}
/** SAN-only match; no CN fallback and no DNS-to-IP equivalence. */
export function matchesX509Hostname(cert: ParsedX509Certificate, hostname: string): boolean {
  if (cert.der.data === 0 || hostname.byteLength < 1 || hostname.byteLength > 253) return false;
  const ipv6 = hostname.byteIndexOf(":") >= 0 ? parseIpv6(hostname) : null;
  if (ipv6 !== null) {
    for (let i = 0; i < cert.ipAddresses.length; i++) if (sameIp(ipv6, cert.ipAddresses[i])) return true;
    return false;
  }
  if (hostname.byteIndexOf(":") >= 0) return false;
  const ipv4 = parseIpv4(hostname);
  if (ipv4 !== null) {
    for (let i = 0; i < cert.ipAddresses.length; i++) if (sameIp(ipv4, cert.ipAddresses[i])) return true;
    return false;
  }
  let numeric = true;
  for (let i = 0; i < hostname.byteLength; i++) { const c = hostname.byteAt(i); if (!((c >= 48 && c <= 57) || c === 46)) numeric = false; }
  if (numeric) return false;
  let reference = lowerAscii(hostname);
  if (reference.byteLength > 1 && reference.byteAt(reference.byteLength - 1) === 46) reference = reference.byteSlice(0, reference.byteLength - 1);
  if (!validDnsName(reference, false)) return false;
  for (let i = 0; i < cert.dnsNames.length; i++) {
    const presented = cert.dnsNames[i];
    if (presented === reference) return true;
    if (presented.byteLength > 2 && presented.byteAt(0) === 42 && presented.byteAt(1) === 46) {
      const dot = reference.byteIndexOf(".");
      if (dot > 0 && reference.byteSlice(dot + 1) === presented.byteSlice(2)) return true;
    }
  }
  return false;
}
