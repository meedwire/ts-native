/**
 * X.509 certificates as Node shows them: PEM blocks, names and times as text,
 * the getPeerCertificate()/toLegacyObject() object and crypto.X509Certificate.
 * One copy for the runtimes of native:crypto and native:tls; the DER parsing
 * is the TLS core's (tls/runtime/core/tls/x509.ts, `lenient` for inspection).
 */
import { Bytes } from "../../tls/runtime/core/bytes";
import { ParsedX509Certificate, parseIpv4, parseIpv6, parseX509Certificate } from "../../tls/runtime/core/tls/x509";
import { __ntsc_crypto_digest_of } from "./digests";
import { __ntsc_crypto_bytes, __ntsc_crypto_text } from "./byte-string";
import { __ntsc_buffer_Buffer, __ntsc_buffer_byte_string, __ntsc_buffer_encode_byte_string, __ntsc_buffer_from_byte_string } from "native:buffer";
import { __ntsc_errors_invalid_arg_type } from "native:errors";
import { __ntsc_array_push_native } from "native:ts";
import { Date } from "native:date";
import { stringFromByte as __ntsc_x509_byte } from "native:string";

// --- PEM and DER ------------------------------------------------------------------------

function __ntsc_x509_der_length(length: number): string {
  if (length < 128) return __ntsc_x509_byte(length);
  if (length < 256) return __ntsc_x509_byte(129) + __ntsc_x509_byte(length);
  return __ntsc_x509_byte(130) + __ntsc_x509_byte((length >>> 8) & 255) + __ntsc_x509_byte(length & 255);
}

/** RSA PRIVATE KEY (PKCS#1) inside a PKCS#8 PrivateKeyInfo, which the signer takes. */
export function __ntsc_x509_pkcs1_to_pkcs8(pkcs1: string): string {
  // version 0, AlgorithmIdentifier { rsaEncryption, NULL }, OCTET STRING { pkcs1 }
  const header = [0x02, 0x01, 0x00, 0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  let body = "";
  let index = 0;
  while (index < header.length) {
    body += __ntsc_x509_byte(header[index]!);
    index += 1;
  }
  body += __ntsc_x509_byte(0x04) + __ntsc_x509_der_length(pkcs1.byteLength) + pkcs1;
  return __ntsc_x509_byte(0x30) + __ntsc_x509_der_length(body.byteLength) + body;
}

/** The DER of every `-----BEGIN <label>-----` block. */
export function __ntsc_x509_pem_blocks(text: string, label: string): Bytes[] {
  const out: Bytes[] = [];
  const begin = "-----BEGIN " + label + "-----";
  const end = "-----END " + label + "-----";
  let from = text.byteIndexOf(begin);
  while (from >= 0) {
    const bodyStart = from + begin.byteLength;
    const stop = text.byteIndexOf(end, bodyStart);
    if (stop < 0) break;
    let base64 = "";
    let index = bodyStart;
    while (index < stop) {
      const code = text.byteAt(index);
      if (code > 32) base64 += text.byteSlice(index, index + 1);
      index += 1;
    }
    const der: string = __ntsc_buffer_encode_byte_string(base64, "base64");
    __ntsc_array_push_native(out, __ntsc_crypto_bytes(der));
    from = text.byteIndexOf(begin, stop + end.byteLength);
  }
  return out;
}

/** A certificate's DER as OpenSSL writes PEM: 64-column base64 between the markers. */
export function __ntsc_x509_pem_of_der(der: string): string {
  const base64: string = __ntsc_buffer_from_byte_string(der).toString("base64");
  let out = "-----BEGIN CERTIFICATE-----\n";
  let at = 0;
  while (at < base64.byteLength) {
    out += base64.byteSlice(at, at + 64) + "\n";
    at += 64;
  }
  return out + "-----END CERTIFICATE-----\n";
}

/** [tag, contentStart, contentEnd] of the element at `at`. */
export function __ntsc_x509_der_header(der: Bytes, at: number): number[] {
  const tag = der.at(at);
  let length = der.at(at + 1);
  let start = at + 2;
  if (length >= 128) {
    const count = length - 128;
    length = 0;
    let index = 0;
    while (index < count) {
      length = length * 256 + der.at(start + index);
      index += 1;
    }
    start += count;
  }
  return [tag, start, start + length];
}

// --- times and addresses ----------------------------------------------------------------

const __NTSC_X509_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function __ntsc_x509_two(value: number): string {
  return value < 10 ? "0" + value : "" + value;
}

/** OpenSSL's ASN1_TIME_print: `Sep  3 10:43:16 2028 GMT`. */
export function __ntsc_x509_time_text(ms: number): string {
  const date = new Date(ms);
  const day = date.getUTCDate();
  return __NTSC_X509_MONTHS[date.getUTCMonth()]! + " " + (day < 10 ? " " + day : "" + day) + " " +
    __ntsc_x509_two(date.getUTCHours()) + ":" + __ntsc_x509_two(date.getUTCMinutes()) + ":" + __ntsc_x509_two(date.getUTCSeconds()) +
    " " + date.getUTCFullYear() + " GMT";
}

export function __ntsc_x509_hex16(group: number): string {
  const digits = "0123456789abcdef";
  if (group === 0) return "0";
  let out = "";
  let rest = group;
  while (rest > 0) {
    out = digits.byteSlice(rest % 16, rest % 16 + 1) + out;
    rest = Math.floor(rest / 16);
  }
  return out;
}

/** Node's canonicalizeIP (inet_pton then inet_ntop); the input when it is no address. */
export function __ntsc_x509_canonical_ip(text: string): string {
  const v4 = parseIpv4(text);
  if (v4 !== null) return v4[0] + "." + v4[1] + "." + v4[2] + "." + v4[3];
  const v6 = parseIpv6(text);
  if (v6 === null) return text;
  const groups: number[] = [];
  let index = 0;
  while (index < 16) {
    __ntsc_array_push_native(groups, v6[index]! * 256 + v6[index + 1]!);
    index += 2;
  }
  // The longest run of two or more zero groups (the first on a tie) becomes "::".
  let bestStart = -1;
  let bestLength = 0;
  index = 0;
  while (index < 8) {
    if (groups[index] === 0) {
      let end = index;
      while (end < 8 && groups[end] === 0) end += 1;
      if (end - index > bestLength && end - index >= 2) {
        bestStart = index;
        bestLength = end - index;
      }
      index = end;
    } else index += 1;
  }
  let out = "";
  index = 0;
  while (index < 8) {
    if (index === bestStart) {
      out += "::";
      index += bestLength;
      continue;
    }
    if (out.byteLength > 0 && !out.endsWith(":")) out += ":";
    out += __ntsc_x509_hex16(groups[index]!);
    index += 1;
  }
  return out;
}

// --- names ------------------------------------------------------------------------------

/** An OID's dotted text (OBJ_obj2txt with no_name). */
function __ntsc_x509_oid_dotted(der: Bytes, start: number, end: number): string {
  let out = "";
  let value = 0;
  let first = true;
  let index = start;
  while (index < end) {
    const byte = der.at(index);
    value = value * 128 + (byte & 127);
    if (byte < 128) {
      if (first) {
        const arc = value < 40 ? 0 : value < 80 ? 1 : 2;
        out = arc + "." + (value - arc * 40);
        first = false;
      } else out += "." + value;
      value = 0;
    }
    index += 1;
  }
  return out;
}

/** OpenSSL's short name of a name attribute, or its dotted OID. */
function __ntsc_x509_attribute_name(oid: string): string {
  if (oid === "2.5.4.3") return "CN";
  if (oid === "2.5.4.6") return "C";
  if (oid === "2.5.4.7") return "L";
  if (oid === "2.5.4.8") return "ST";
  if (oid === "2.5.4.10") return "O";
  if (oid === "2.5.4.11") return "OU";
  if (oid === "1.2.840.113549.1.9.1") return "emailAddress";
  if (oid === "2.5.4.5") return "serialNumber";
  if (oid === "2.5.4.4") return "SN";
  if (oid === "2.5.4.9") return "street";
  if (oid === "2.5.4.12") return "title";
  if (oid === "2.5.4.13") return "description";
  if (oid === "2.5.4.15") return "businessCategory";
  if (oid === "2.5.4.17") return "postalCode";
  if (oid === "2.5.4.41") return "name";
  if (oid === "2.5.4.42") return "GN";
  if (oid === "2.5.4.43") return "initials";
  if (oid === "2.5.4.44") return "generationQualifier";
  if (oid === "2.5.4.46") return "dnQualifier";
  if (oid === "2.5.4.65") return "pseudonym";
  if (oid === "2.5.4.97") return "organizationIdentifier";
  if (oid === "0.9.2342.19200300.100.1.25") return "DC";
  if (oid === "0.9.2342.19200300.100.1.1") return "UID";
  if (oid === "1.3.6.1.4.1.311.60.2.1.1") return "jurisdictionL";
  if (oid === "1.3.6.1.4.1.311.60.2.1.2") return "jurisdictionST";
  if (oid === "1.3.6.1.4.1.311.60.2.1.3") return "jurisdictionC";
  return oid;
}

/** A code point as UTF-8 bytes. */
function __ntsc_x509_utf8(code: number): string {
  if (code < 128) return __ntsc_x509_byte(code);
  if (code < 2048) return __ntsc_x509_byte(192 | (code >> 6)) + __ntsc_x509_byte(128 | (code & 63));
  if (code < 65536) {
    return __ntsc_x509_byte(224 | (code >> 12)) + __ntsc_x509_byte(128 | ((code >> 6) & 63)) + __ntsc_x509_byte(128 | (code & 63));
  }
  return __ntsc_x509_byte(240 | (code >> 18)) + __ntsc_x509_byte(128 | ((code >> 12) & 63)) +
    __ntsc_x509_byte(128 | ((code >> 6) & 63)) + __ntsc_x509_byte(128 | (code & 63));
}

/** An ASN.1 string as UTF-8 (ASN1_STRING_to_UTF8): BMP/Universal decoded, one-byte types as Latin-1. */
function __ntsc_x509_string_utf8(der: Bytes, tag: number, start: number, end: number): string {
  let out = "";
  let index = start;
  if (tag === 12) {
    while (index < end) {
      out += __ntsc_x509_byte(der.at(index));
      index += 1;
    }
    return out;
  }
  const width = tag === 30 ? 2 : tag === 28 ? 4 : 1;
  while (index + width <= end) {
    let code = 0;
    let at = 0;
    while (at < width) {
      code = code * 256 + der.at(index + at);
      at += 1;
    }
    out += __ntsc_x509_utf8(code);
    index += width;
  }
  return out;
}

const __NTSC_X509_HEX = "0123456789ABCDEF";

function __ntsc_x509_hex_byte(value: number): string {
  return __NTSC_X509_HEX.charAt(value >> 4) + __NTSC_X509_HEX.charAt(value & 15);
}

/** A value escaped as X509_NAME_print_ex does with ASN1_STRFLGS_ESC_2253 (and ESC_CTRL when `control`). */
function __ntsc_x509_escape_2253(value: string, control: boolean): string {
  let out = "";
  let index = 0;
  const last = value.byteLength - 1;
  while (index < value.byteLength) {
    const c = value.byteAt(index);
    const ch = value.byteSlice(index, index + 1);
    if (c >= 128) out += ch;
    else if (c === 44 || c === 43 || c === 34 || c === 92 || c === 60 || c === 62 || c === 59) out += "\\" + ch;
    else if ((index === 0 && (c === 35 || c === 32)) || (index === last && c === 32)) out += "\\" + ch;
    else if (control && (c < 32 || c === 127)) out += "\\" + __ntsc_x509_hex_byte(c);
    else out += ch;
    index += 1;
  }
  return out;
}

/** Each AVA of a Name in order: [[rdn index, attribute name, UTF-8 value], ...]. */
function __ntsc_x509_name_entries(der: Bytes, start: number, end: number): unknown[][] {
  const out: unknown[][] = [];
  let at = start;
  let rdn = 0;
  while (at < end) {
    const set = __ntsc_x509_der_header(der, at);
    let inner = set[1]!;
    while (inner < set[2]!) {
      const pair = __ntsc_x509_der_header(der, inner);
      const oid = __ntsc_x509_der_header(der, pair[1]!);
      const value = __ntsc_x509_der_header(der, oid[2]!);
      const entry: unknown[] = [rdn, __ntsc_x509_attribute_name(__ntsc_x509_oid_dotted(der, oid[1]!, oid[2]!)),
        __ntsc_x509_string_utf8(der, value[0]!, value[1]!, value[2]!)];
      __ntsc_array_push_native(out, entry);
      inner = pair[2]!;
    }
    rdn += 1;
    at = set[2]!;
  }
  return out;
}

/**
 * A Name as text: Node's multiline form (`C=US\nCN=x`, ` + ` inside an RDN) or,
 * with `reversed`, the RFC 2253 one (`CN=x,C=US`, `+` inside) of DirName.
 */
function __ntsc_x509_name_text(der: Bytes, start: number, end: number, reversed: boolean): string {
  const entries = __ntsc_x509_name_entries(der, start, end);
  let out = "";
  let index = reversed ? entries.length - 1 : 0;
  let previous = -1;
  while (reversed ? index >= 0 : index < entries.length) {
    const entry = entries[index]!;
    const rdn = entry[0] as number;
    if (previous >= 0) out += rdn === previous ? (reversed ? "+" : " + ") : (reversed ? "," : "\n");
    out += (entry[1] as string) + "=" + __ntsc_x509_escape_2253(entry[2] as string, !reversed);
    previous = rdn;
    index += reversed ? -1 : 1;
  }
  return out;
}

/** A Name as Node's legacy object: { C, ST, ..., CN }, a repeated attribute as an array. */
export function __ntsc_x509_name_object(der: Bytes, start: number, end: number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const entries = __ntsc_x509_name_entries(der, start, end);
  let index = 0;
  while (index < entries.length) {
    const key = entries[index]![1] as string;
    const value = entries[index]![2] as string;
    const existing = out[key];
    if (existing === undefined) out[key] = value;
    else if (Array.isArray(existing)) __ntsc_array_push_native(existing as string[], value);
    else out[key] = [existing as string, value];
    index += 1;
  }
  return out;
}

// --- general names (SAN, AIA) as Node prints them ---------------------------------------

/** node_crypto_common's PrintAltName: as is when safe, else a JSON-style quoted string. */
function __ntsc_x509_alt_name(name: string, utf8: boolean, prefix: string): string {
  let safe = true;
  let index = 0;
  while (index < name.byteLength && safe) {
    const c = name.byteAt(index);
    if (c === 34 || c === 92 || c === 44 || c === 39) safe = false;
    else if (utf8 ? c < 32 || c === 127 : c < 32 || c > 126) safe = false;
    index += 1;
  }
  const head = prefix.byteLength > 0 ? prefix + ":" : "";
  if (safe) return head + name;
  const hex = "0123456789abcdef";
  let out = "\"" + head;
  index = 0;
  while (index < name.byteLength) {
    const c = name.byteAt(index);
    const ch = name.byteSlice(index, index + 1);
    if (c === 34 || c === 92) out += "\\" + ch;
    else if ((c >= 32 && c !== 44 && c <= 126) || (utf8 && c >= 128)) out += ch;
    else out += "\\u00" + hex.charAt(c >> 4) + hex.charAt(c & 15);
    index += 1;
  }
  return out + "\"";
}

/** The raw bytes of a range as a byte string. */
function __ntsc_x509_range(der: Bytes, start: number, end: number): string {
  let out = "";
  let index = start;
  while (index < end) {
    out += __ntsc_x509_byte(der.at(index));
    index += 1;
  }
  return out;
}

/** One GeneralName (RFC 5280) as node_crypto_common's PrintGeneralName. */
function __ntsc_x509_general_name(der: Bytes, at: number): string {
  const header = __ntsc_x509_der_header(der, at);
  const tag = header[0]!;
  const start = header[1]!;
  const end = header[2]!;
  if (tag === 130) return "DNS:" + __ntsc_x509_alt_name(__ntsc_x509_range(der, start, end), false, "");
  if (tag === 134) return "URI:" + __ntsc_x509_alt_name(__ntsc_x509_range(der, start, end), false, "");
  if (tag === 129) return "email:" + __ntsc_x509_alt_name(__ntsc_x509_range(der, start, end), false, "");
  if (tag === 164) {
    const name = __ntsc_x509_der_header(der, start);
    return "DirName:" + __ntsc_x509_alt_name(__ntsc_x509_name_text(der, name[1]!, name[2]!, true), true, "");
  }
  if (tag === 135) {
    if (end - start === 4) return "IP Address:" + der.at(start) + "." + der.at(start + 1) + "." + der.at(start + 2) + "." + der.at(start + 3);
    if (end - start !== 16) return "IP Address:<invalid length=" + (end - start) + ">";
    let out = "IP Address:";
    let index = 0;
    while (index < 8) {
      const pair = der.at(start + index * 2) * 256 + der.at(start + index * 2 + 1);
      out += (index > 0 ? ":" : "") + __ntsc_x509_hex16(pair).toUpperCase();
      index += 1;
    }
    return out;
  }
  if (tag === 136) return "Registered ID:" + __ntsc_x509_oid_dotted(der, start, end);
  if (tag === 160) {
    const type = __ntsc_x509_der_header(der, start);
    const oid = __ntsc_x509_oid_dotted(der, type[1]!, type[2]!);
    let prefix = "";
    let unicode = true;
    if (oid === "1.3.6.1.5.5.7.8.9") prefix = "SmtpUTF8Mailbox";
    else if (oid === "1.3.6.1.5.5.7.8.5") prefix = "XmppAddr";
    else if (oid === "1.3.6.1.5.5.7.8.7") { prefix = "SRVName"; unicode = false; }
    else if (oid === "1.3.6.1.4.1.311.20.2.3") prefix = "UPN";
    else if (oid === "1.3.6.1.5.5.7.8.8") prefix = "NAIRealm";
    const wrapper = __ntsc_x509_der_header(der, type[2]!);
    const value = __ntsc_x509_der_header(der, wrapper[1]!);
    if (prefix.byteLength === 0 || value[0] !== (unicode ? 12 : 22)) return "othername:<unsupported>";
    return "othername:" + __ntsc_x509_alt_name(__ntsc_x509_range(der, value[1]!, value[2]!), unicode, prefix);
  }
  if (tag === 163) return "X400Name:<unsupported>";
  if (tag === 165) return "EdiPartyName:<unsupported>";
  return "";
}

/** Every extension: [[dotted OID, value start, value end], ...] (the OCTET STRING's content). */
function __ntsc_x509_extensions(cert: ParsedX509Certificate): unknown[][] {
  const out: unknown[][] = [];
  const der = cert.der;
  let at = cert.spki.end;
  const end = cert.tbs.end;
  while (at < end) {
    const field = __ntsc_x509_der_header(der, at);
    if (field[0] === 163) {
      const list = __ntsc_x509_der_header(der, field[1]!);
      let item = list[1]!;
      while (item < list[2]!) {
        const extension = __ntsc_x509_der_header(der, item);
        const oid = __ntsc_x509_der_header(der, extension[1]!);
        let cursor = oid[2]!;
        if (der.at(cursor) === 1) cursor = __ntsc_x509_der_header(der, cursor)[2]!;
        const payload = __ntsc_x509_der_header(der, cursor);
        const entry: unknown[] = [__ntsc_x509_oid_dotted(der, oid[1]!, oid[2]!), payload[1]!, payload[2]!];
        __ntsc_array_push_native(out, entry);
        item = extension[2]!;
      }
    }
    at = field[2]!;
  }
  return out;
}

function __ntsc_x509_extension(cert: ParsedX509Certificate, oid: string): number[] | null {
  const extensions = __ntsc_x509_extensions(cert);
  let index = 0;
  while (index < extensions.length) {
    if ((extensions[index]![0] as string) === oid) return [extensions[index]![1] as number, extensions[index]![2] as number];
    index += 1;
  }
  return null;
}

/** subjectAltName: every GeneralName in order, ", " between; undefined without the extension. */
function __ntsc_x509_subject_alt_name(cert: ParsedX509Certificate): string | undefined {
  const range = __ntsc_x509_extension(cert, "2.5.29.17");
  if (range === null) return undefined;
  const names = __ntsc_x509_der_header(cert.der, range[0]!);
  const parts: string[] = [];
  let at = names[1]!;
  while (at < names[2]!) {
    __ntsc_array_push_native(parts, __ntsc_x509_general_name(cert.der, at));
    at = __ntsc_x509_der_header(cert.der, at)[2]!;
  }
  return parts.join(", ");
}

/** infoAccess: `<method> - <GeneralName>` per AccessDescription, "\n" between. */
function __ntsc_x509_info_access(cert: ParsedX509Certificate): string | undefined {
  const range = __ntsc_x509_extension(cert, "1.3.6.1.5.5.7.1.1");
  if (range === null) return undefined;
  const der = cert.der;
  const list = __ntsc_x509_der_header(der, range[0]!);
  const lines: string[] = [];
  let at = list[1]!;
  while (at < list[2]!) {
    const description = __ntsc_x509_der_header(der, at);
    const method = __ntsc_x509_der_header(der, description[1]!);
    const oid = __ntsc_x509_oid_dotted(der, method[1]!, method[2]!);
    const name = oid === "1.3.6.1.5.5.7.48.1" ? "OCSP" : oid === "1.3.6.1.5.5.7.48.2" ? "CA Issuers" : oid;
    __ntsc_array_push_native(lines, name + " - " + __ntsc_x509_general_name(der, method[2]!));
    at = description[2]!;
  }
  return lines.join("\n");
}

/** The extended key usages as dotted OIDs; undefined without the extension. */
function __ntsc_x509_ext_key_usage(cert: ParsedX509Certificate): string[] | undefined {
  const range = __ntsc_x509_extension(cert, "2.5.29.37");
  if (range === null) return undefined;
  const der = cert.der;
  const list = __ntsc_x509_der_header(der, range[0]!);
  const out: string[] = [];
  let at = list[1]!;
  while (at < list[2]!) {
    const item = __ntsc_x509_der_header(der, at);
    __ntsc_array_push_native(out, __ntsc_x509_oid_dotted(der, item[1]!, item[2]!));
    at = item[2]!;
  }
  return out;
}

/** BN_bn2hex: uppercase, leading zero bytes dropped ("0" for zero). */
function __ntsc_x509_bn_hex(der: Bytes, start: number, end: number): string {
  let index = start;
  while (index < end && der.at(index) === 0) index += 1;
  if (index === end) return "0";
  let out = "";
  while (index < end) {
    out += __ntsc_x509_hex_byte(der.at(index));
    index += 1;
  }
  return out;
}

/** Uppercase hex bytes joined by ":" (the fingerprint form). */
function __ntsc_x509_colon_hex(bytes: Bytes): string {
  let out = "";
  let index = 0;
  while (index < bytes.length) {
    out += (index > 0 ? ":" : "") + __ntsc_x509_hex_byte(bytes.at(index));
    index += 1;
  }
  bytes.close();
  return out;
}

/** SHA-1 (1), SHA-256 (256) or SHA-512 (512) fingerprint of the DER. */
function __ntsc_x509_fingerprint(der: Bytes, kind: number): string {
  const name = kind === 256 ? "sha256" : kind === 512 ? "sha512" : "sha1";
  return __ntsc_x509_colon_hex(__ntsc_crypto_bytes(__ntsc_crypto_digest_of(name, __ntsc_crypto_text(der))));
}

/** The subject public key: [asymmetricKeyType, bits, curve OID text or ""]. */
function __ntsc_x509_key_info(cert: ParsedX509Certificate): unknown[] {
  const der = cert.der;
  const algorithm = __ntsc_x509_der_header(der, cert.spki.content);
  const oid = __ntsc_x509_der_header(der, algorithm[1]!);
  const type = __ntsc_x509_oid_dotted(der, oid[1]!, oid[2]!);
  if (type === "1.2.840.113549.1.1.1" || type === "1.2.840.113549.1.1.10") {
    const modulus = cert.rsaModulusBytes();
    let bits = 0;
    if (modulus !== null) {
      if (modulus.length > 0) {
        let top = modulus.at(0);
        bits = (modulus.length - 1) * 8;
        while (top > 0) { bits += 1; top = top >> 1; }
      }
      modulus.close();
    }
    return [type === "1.2.840.113549.1.1.1" ? "rsa" : "rsa-pss", bits, ""];
  }
  if (type === "1.2.840.10045.2.1") {
    const parameters = __ntsc_x509_der_header(der, oid[2]!);
    const curve = __ntsc_x509_oid_dotted(der, parameters[1]!, parameters[2]!);
    const bits = curve === "1.3.132.0.34" ? 384 : curve === "1.3.132.0.35" ? 521 : 256;
    return ["ec", bits, curve];
  }
  if (type === "1.3.101.112") return ["ed25519", 253, ""];
  if (type === "1.3.101.113") return ["ed448", 456, ""];
  if (type === "1.3.101.110") return ["x25519", 253, ""];
  if (type === "1.3.101.111") return ["x448", 448, ""];
  if (type === "1.2.840.10040.4.1") return ["dsa", 0, ""];
  return ["", 0, ""];
}

/** OpenSSL's curve short name and NIST name of a curve OID. */
function __ntsc_x509_curve_names(curve: string): string[] {
  if (curve === "1.2.840.10045.3.1.7") return ["prime256v1", "P-256"];
  if (curve === "1.3.132.0.34") return ["secp384r1", "P-384"];
  if (curve === "1.3.132.0.35") return ["secp521r1", "P-521"];
  if (curve === "1.3.132.0.10") return ["secp256k1", ""];
  return [curve, ""];
}

/** The legacy infoAccess object (_tls_common's translatePeerCertificate): { "OCSP - URI": [...] }. */
function __ntsc_x509_info_access_object(text: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const lines = text.split("\n");
  let index = 0;
  while (index < lines.length) {
    const line = lines[index]!;
    const colon = line.byteIndexOf(":");
    if (colon >= 0) {
      const key = line.byteSlice(0, colon);
      let value = line.byteSlice(colon + 1);
      if (value.startsWith("\"") && value.endsWith("\"")) value = __ntsc_x509_unquote(value);
      const existing = out[key];
      if (existing === undefined) out[key] = [value];
      else __ntsc_array_push_native(existing as string[], value);
    }
    index += 1;
  }
  return out;
}

/** A PrintAltName-quoted string back to its text (JSON.parse of what __ntsc_x509_alt_name writes). */
function __ntsc_x509_unquote(quoted: string): string {
  let out = "";
  let index = 1;
  const end = quoted.byteLength - 1;
  while (index < end) {
    const ch = quoted.byteSlice(index, index + 1);
    if (ch === "\\" && index + 1 < end) {
      const next = quoted.byteSlice(index + 1, index + 2);
      if (next === "u" && index + 5 < end + 1) {
        out += __ntsc_x509_byte(parseInt(quoted.byteSlice(index + 2, index + 6), 16));
        index += 6;
        continue;
      }
      out += next;
      index += 2;
      continue;
    }
    out += ch;
    index += 1;
  }
  return out;
}

/** Node's legacy certificate object: getPeerCertificate(), X509Certificate#toLegacyObject(). */
export function __ntsc_x509_legacy_object(der: Bytes): Record<string, unknown> {
  const cert = parseX509Certificate(der, true);
  try {
    const out: Record<string, unknown> = {};
    out["subject"] = __ntsc_x509_name_object(cert.der, cert.subject.content, cert.subject.end);
    out["issuer"] = __ntsc_x509_name_object(cert.der, cert.issuer.content, cert.issuer.end);
    const altNames = __ntsc_x509_subject_alt_name(cert);
    if (altNames !== undefined) out["subjectaltname"] = altNames;
    const info = __ntsc_x509_info_access(cert);
    if (info !== undefined) out["infoAccess"] = __ntsc_x509_info_access_object(info);
    out["ca"] = cert.isCa;
    const key = __ntsc_x509_key_info(cert);
    if (key[0] === "rsa") {
      const modulus = __ntsc_x509_der_header(cert.der, cert.rsaModulus.start);
      out["modulus"] = __ntsc_x509_bn_hex(cert.der, modulus[1]!, modulus[2]!);
      out["bits"] = key[1];
      const exponent = __ntsc_x509_der_header(cert.der, modulus[2]!);
      // BN_print: no leading zero digit (0x10001, not 0x010001).
      let digits = __ntsc_x509_bn_hex(cert.der, exponent[1]!, exponent[2]!);
      if (digits.byteLength > 1 && digits.startsWith("0")) digits = digits.byteSlice(1);
      out["exponent"] = "0x" + digits;
      const spki = cert.spkiDer();
      out["pubkey"] = __ntsc_buffer_from_byte_string(__ntsc_crypto_text(spki));
      spki.close();
    } else if (key[0] === "ec") {
      out["bits"] = key[1];
      const point = cert.publicKeyBits();
      out["pubkey"] = __ntsc_buffer_from_byte_string(__ntsc_crypto_text(point));
      point.close();
      const names = __ntsc_x509_curve_names(key[2] as string);
      out["asn1Curve"] = names[0];
      if (names[1]!.byteLength > 0) out["nistCurve"] = names[1];
    }
    out["valid_from"] = __ntsc_x509_time_text(cert.notBeforeMs);
    out["valid_to"] = __ntsc_x509_time_text(cert.notAfterMs);
    out["fingerprint"] = __ntsc_x509_fingerprint(cert.der, 1);
    out["fingerprint256"] = __ntsc_x509_fingerprint(cert.der, 256);
    out["fingerprint512"] = __ntsc_x509_fingerprint(cert.der, 512);
    const usage = __ntsc_x509_ext_key_usage(cert);
    if (usage !== undefined) out["ext_key_usage"] = usage;
    out["serialNumber"] = __ntsc_x509_bn_hex(cert.der, cert.serial.content, cert.serial.end);
    out["raw"] = __ntsc_buffer_from_byte_string(__ntsc_crypto_text(der));
    return out;
  } finally { cert.close(); }
}

/** The issuer and subject Name DERs of a certificate, as byte strings. */
function __ntsc_x509_names(der: Bytes): string[] {
  const cert = parseX509Certificate(der, true);
  try {
    const issuer = cert.issuerDer();
    const subject = cert.subjectDer();
    const out = [__ntsc_crypto_text(issuer), __ntsc_crypto_text(subject)];
    issuer.close();
    subject.close();
    return out;
  } finally { cert.close(); }
}

/** X509_check_issued's name test: `child`'s issuer is `parent`'s subject. */
export function __ntsc_x509_issued_by(child: Bytes, parent: Bytes): boolean {
  return __ntsc_x509_names(child)[0] === __ntsc_x509_names(parent)[1];
}

/** Issued by itself (a root). */
export function __ntsc_x509_self_issued(der: Bytes): boolean {
  const names = __ntsc_x509_names(der);
  return names[0] === names[1];
}

/** The issuer Name DER of a certificate. */
export function __ntsc_x509_issuer_name(der: Bytes): string {
  return __ntsc_x509_names(der)[0]!;
}

// --- crypto.KeyObject (the public key of a certificate) and crypto.X509Certificate --------

/** A public key as Node's KeyObject shows it (type, asymmetricKeyType, asymmetricKeyDetails). */
export class __ntsc_crypto_KeyObject {
  type: string;
  asymmetricKeyType: string | undefined;
  asymmetricKeyDetails: Record<string, unknown> | undefined;
  constructor(type: string, asymmetricKeyType: string | undefined, asymmetricKeyDetails: Record<string, unknown> | undefined) {
    this.type = type;
    this.asymmetricKeyType = asymmetricKeyType;
    this.asymmetricKeyDetails = asymmetricKeyDetails;
  }
}

function __ntsc_x509_pem_error(code: string, message: string): Error {
  const error = new Error(message);
  (error as unknown as Record<string, unknown>)["code"] = code;
  return error;
}

/** Node's crypto.X509Certificate: PEM (the first CERTIFICATE block) or DER; every getter reads the kept DER. */
export class __ntsc_crypto_X509Certificate {
  /** The DER as a byte string. */
  __ntsc_der: string;
  /** The next certificate of a peer's chain when it issued this one (getPeerX509Certificate). */
  __ntsc_issuer: __ntsc_crypto_X509Certificate | undefined;
  constructor(buffer: unknown) {
    let text = "";
    if (typeof buffer === "string") text = buffer;
    else if (buffer instanceof Uint8Array) text = __ntsc_buffer_byte_string(buffer);
    else throw __ntsc_errors_invalid_arg_type("buffer", "of type string or an instance of Buffer, TypedArray, or DataView", buffer);
    this.__ntsc_issuer = undefined;
    const blocks = __ntsc_x509_pem_blocks(text, "CERTIFICATE");
    let der: Bytes;
    if (blocks.length > 0) {
      der = blocks[0]!;
      let index = 1;
      while (index < blocks.length) {
        blocks[index]!.close();
        index += 1;
      }
    } else {
      if (text.byteLength === 0 || text.byteAt(0) !== 48) throw __ntsc_x509_pem_error("ERR_OSSL_PEM_NO_START_LINE", "error:0480006C:PEM routines::no start line");
      der = __ntsc_crypto_bytes(text);
    }
    try {
      parseX509Certificate(der, true).close();
    } catch (error) {
      der.close();
      throw blocks.length > 0
        ? __ntsc_x509_pem_error("ERR_OSSL_ASN1_WRONG_TAG", "error:068000A8:asn1 encoding routines::wrong tag")
        : __ntsc_x509_pem_error("ERR_OSSL_PEM_NO_START_LINE", "error:0480006C:PEM routines::no start line");
    }
    this.__ntsc_der = __ntsc_crypto_text(der);
    der.close();
  }
  /** The kept DER parsed again (closed by the caller). */
  __ntsc_parse(): ParsedX509Certificate {
    const der = __ntsc_crypto_bytes(this.__ntsc_der);
    try { return parseX509Certificate(der, true); }
    finally { der.close(); }
  }
  get subject(): string {
    const cert = this.__ntsc_parse();
    try { return __ntsc_x509_name_text(cert.der, cert.subject.content, cert.subject.end, false); }
    finally { cert.close(); }
  }
  get issuer(): string {
    const cert = this.__ntsc_parse();
    try { return __ntsc_x509_name_text(cert.der, cert.issuer.content, cert.issuer.end, false); }
    finally { cert.close(); }
  }
  get subjectAltName(): string | undefined {
    const cert = this.__ntsc_parse();
    try { return __ntsc_x509_subject_alt_name(cert); }
    finally { cert.close(); }
  }
  get infoAccess(): string | undefined {
    const cert = this.__ntsc_parse();
    try { return __ntsc_x509_info_access(cert); }
    finally { cert.close(); }
  }
  get issuerCertificate(): __ntsc_crypto_X509Certificate | undefined {
    return this.__ntsc_issuer;
  }
  get validFrom(): string {
    const cert = this.__ntsc_parse();
    try { return __ntsc_x509_time_text(cert.notBeforeMs); }
    finally { cert.close(); }
  }
  get validTo(): string {
    const cert = this.__ntsc_parse();
    try { return __ntsc_x509_time_text(cert.notAfterMs); }
    finally { cert.close(); }
  }
  get validFromDate(): Date {
    const cert = this.__ntsc_parse();
    try { return new Date(cert.notBeforeMs); }
    finally { cert.close(); }
  }
  get validToDate(): Date {
    const cert = this.__ntsc_parse();
    try { return new Date(cert.notAfterMs); }
    finally { cert.close(); }
  }
  get fingerprint(): string {
    const der = __ntsc_crypto_bytes(this.__ntsc_der);
    try { return __ntsc_x509_fingerprint(der, 1); }
    finally { der.close(); }
  }
  get fingerprint256(): string {
    const der = __ntsc_crypto_bytes(this.__ntsc_der);
    try { return __ntsc_x509_fingerprint(der, 256); }
    finally { der.close(); }
  }
  get fingerprint512(): string {
    const der = __ntsc_crypto_bytes(this.__ntsc_der);
    try { return __ntsc_x509_fingerprint(der, 512); }
    finally { der.close(); }
  }
  /** The extended key usages (Node names this keyUsage). */
  get keyUsage(): string[] | undefined {
    const cert = this.__ntsc_parse();
    try { return __ntsc_x509_ext_key_usage(cert); }
    finally { cert.close(); }
  }
  get serialNumber(): string {
    const cert = this.__ntsc_parse();
    try { return __ntsc_x509_bn_hex(cert.der, cert.serial.content, cert.serial.end); }
    finally { cert.close(); }
  }
  get raw(): __ntsc_buffer_Buffer {
    return __ntsc_buffer_from_byte_string(this.__ntsc_der);
  }
  get ca(): boolean {
    const cert = this.__ntsc_parse();
    try { return cert.isCa; }
    finally { cert.close(); }
  }
  get publicKey(): __ntsc_crypto_KeyObject {
    const cert = this.__ntsc_parse();
    try {
      const key = __ntsc_x509_key_info(cert);
      const details: Record<string, unknown> = {};
      if (key[0] === "rsa" || key[0] === "rsa-pss") details["modulusLength"] = key[1];
      else if (key[0] === "ec") details["namedCurve"] = __ntsc_x509_curve_names(key[2] as string)[0];
      return new __ntsc_crypto_KeyObject("public", key[0] === "" ? undefined : key[0] as string, details);
    } finally { cert.close(); }
  }
  toString(): string {
    return __ntsc_x509_pem_of_der(this.__ntsc_der);
  }
  toJSON(): string {
    return this.toString();
  }
  toLegacyObject(): Record<string, unknown> {
    const der = __ntsc_crypto_bytes(this.__ntsc_der);
    try { return __ntsc_x509_legacy_object(der); }
    finally { der.close(); }
  }
  /** X509_check_host: the certificate's DNS name (the subject CN without one) that matches, or undefined. */
  checkHost(name: unknown, _options?: unknown): string | undefined {
    if (typeof name !== "string") throw __ntsc_errors_invalid_arg_type("name", "of type string", name);
    const cert = this.__ntsc_parse();
    try {
      const candidates: string[] = [];
      const range = __ntsc_x509_extension(cert, "2.5.29.17");
      if (range !== null) {
        const names = __ntsc_x509_der_header(cert.der, range[0]!);
        let at = names[1]!;
        while (at < names[2]!) {
          const entry = __ntsc_x509_der_header(cert.der, at);
          if (entry[0] === 130) __ntsc_array_push_native(candidates, __ntsc_x509_range(cert.der, entry[1]!, entry[2]!));
          at = entry[2]!;
        }
      }
      if (candidates.length === 0) {
        const entries = __ntsc_x509_name_entries(cert.der, cert.subject.content, cert.subject.end);
        let index = entries.length - 1;
        while (index >= 0) {
          if ((entries[index]![1] as string) === "CN") {
            __ntsc_array_push_native(candidates, entries[index]![2] as string);
            break;
          }
          index -= 1;
        }
      }
      const host = name.toLowerCase();
      let index = 0;
      while (index < candidates.length) {
        if (__ntsc_x509_host_matches(candidates[index]!.toLowerCase(), host)) return candidates[index];
        index += 1;
      }
      return undefined;
    } finally { cert.close(); }
  }
  /** X509_check_ip_asc: `ip` when an iPAddress SAN equals it, else undefined. */
  checkIP(ip: unknown): string | undefined {
    if (typeof ip !== "string") throw __ntsc_errors_invalid_arg_type("ip", "of type string", ip);
    const wanted = parseIpv4(ip) ?? parseIpv6(ip);
    if (wanted === null) return undefined;
    const cert = this.__ntsc_parse();
    try {
      let index = 0;
      while (index < cert.ipAddresses.length) {
        const address = cert.ipAddresses[index]!;
        if (address.length === wanted.length) {
          let same = true;
          let at = 0;
          while (at < address.length) {
            if (address[at] !== wanted[at]) same = false;
            at += 1;
          }
          if (same) return ip;
        }
        index += 1;
      }
      return undefined;
    } finally { cert.close(); }
  }
  /** X509_check_issued(otherCert, this): this certificate's issuer is `otherCert`'s subject. */
  checkIssued(otherCert: unknown): boolean {
    if (!(otherCert instanceof __ntsc_crypto_X509Certificate)) {
      throw __ntsc_errors_invalid_arg_type("otherCert", "an instance of X509Certificate", otherCert);
    }
    const cert = this.__ntsc_parse();
    const other = otherCert.__ntsc_parse();
    try {
      return __ntsc_x509_range(cert.der, cert.issuer.start, cert.issuer.end) ===
        __ntsc_x509_range(other.der, other.subject.start, other.subject.end);
    } finally {
      cert.close();
      other.close();
    }
  }
}

/** One reference name against one presented name: exact, or a wildcard in the leftmost label (partial allowed). */
function __ntsc_x509_host_matches(pattern: string, host: string): boolean {
  if (pattern === host) return true;
  const star = pattern.byteIndexOf("*");
  if (star < 0) return false;
  const firstDot = pattern.byteIndexOf(".");
  if (firstDot < 0 || star > firstDot || pattern.byteIndexOf("*", star + 1) >= 0) return false;
  // At least two labels after the wildcard's (OpenSSL's valid_star).
  if (pattern.byteIndexOf(".", firstDot + 1) < 0) return false;
  const hostDot = host.byteIndexOf(".");
  if (hostDot < 0 || host.byteSlice(hostDot) !== pattern.byteSlice(firstDot)) return false;
  const label = host.byteSlice(0, hostDot);
  const prefix = pattern.byteSlice(0, star);
  const suffix = pattern.byteSlice(star + 1, firstDot);
  return label.byteLength >= prefix.byteLength + suffix.byteLength && label.startsWith(prefix) && label.endsWith(suffix) &&
    (label.byteLength > 0);
}

/** The X509Certificate of a DER, with `issuer` as its issuerCertificate. */
export function __ntsc_x509_certificate_of_der(der: Bytes, issuer: __ntsc_crypto_X509Certificate | undefined): __ntsc_crypto_X509Certificate {
  const cert = new __ntsc_crypto_X509Certificate(__ntsc_buffer_from_byte_string(__ntsc_crypto_text(der)));
  cert.__ntsc_issuer = issuer;
  return cert;
}
