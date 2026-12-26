// otpauth 9.6.0 (https://github.com/hectorm/otpauth, MIT, see LICENSE.md) in TypeScript for ts-native: the same names, results and errors.
// Not here: SHA-224 and SHA-3, which `native:crypto` does not have (`Invalid digest`), and what a text that is not ASCII changes in `.length`.
import "native:string";
import { Buffer } from "native:buffer";
import { createHmac, randomBytes, timingSafeEqual } from "native:crypto";
import { Date } from "native:date";

export type Hmac = (algorithm: string, key: Uint8Array, message: Uint8Array) => Uint8Array;

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", HEX = "0123456789ABCDEF";

const uintDecode = (num: number): Uint8Array => {
  const out = new Uint8Array(8);
  let acc = num;
  for (let i = 7; i >= 0 && acc !== 0; i--) {
    const byte = acc & 255;
    out[i] = byte;
    acc = (acc - byte) / 256;
  }
  return out;
};

const canonicalizeAlgorithm = (algorithm: string): string => {
  if (/^(?:SHA-?1|SSL3-SHA1)$/i.test(algorithm)) return "SHA1";
  const two = /^SHA(?:2?-)?(224|256|384|512)$/i.exec(algorithm);
  if (two !== null) return `SHA${two[1]}`;
  const three = /^SHA3-(224|256|384|512)$/i.exec(algorithm);
  if (three !== null) return `SHA3-${three[1]}`;
  throw new TypeError(`Unknown hash algorithm: ${algorithm}`);
};

const hmacDigest = (algorithm: string, key: Uint8Array, message: Uint8Array): Uint8Array => createHmac(algorithm, key).update(message).digest();

/** The value of the character at `at`; past the end there is none, which is an error as any other character out of the alphabet. */
const digitOf = (alphabet: string, text: string, at: number): number => at < text.length ? alphabet.indexOf(text.charAt(at)) : -1;

const base32Decode = (text: string): Uint8Array => {
  const clean = text.replace(/ /g, "").toUpperCase();
  let end = clean.length;
  while (end > 0 && clean.charAt(end - 1) === "=") --end;
  const out = new Uint8Array(end * 5 / 8 | 0);
  let bits = 0, value = 0, index = 0;
  for (let i = 0; i < end; i++) {
    const digit = digitOf(BASE32, clean, i);
    if (digit === -1) throw new TypeError(`Invalid character found: ${clean.charAt(i)}`);
    value = value << 5 | digit;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out[index++] = value >>> bits;
    }
  }
  return out;
};

const base32Encode = (bytes: Uint8Array): string => {
  let bits = 0, value = 0, out = "";
  for (const byte of bytes) {
    value = value << 8 | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32.charAt(value >>> bits - 5 & 31);
      bits -= 5;
    }
  }
  return bits > 0 ? out + BASE32.charAt(value << 5 - bits & 31) : out;
};

const hexDecode = (text: string): Uint8Array => {
  const clean = text.replace(/ /g, "").toUpperCase(), out = new Uint8Array(clean.length / 2 | 0);
  for (let i = 0; i < clean.length; i += 2) {
    const high = digitOf(HEX, clean, i), low = digitOf(HEX, clean, i + 1);
    if (high === -1 || low === -1) throw new TypeError(`Invalid character found: ${clean.substring(i, i + 2)}`);
    out[i / 2] = high << 4 | low;
  }
  return out;
};

export class Secret {
  readonly bytes: Uint8Array;
  constructor({ buffer, size = 20 }: { buffer?: ArrayBufferLike; size?: number } = {}) {
    this.bytes = buffer === undefined ? new Uint8Array(randomBytes(size)) : new Uint8Array(buffer);
  }
  static of(bytes: Uint8Array): Secret { return new Secret({ buffer: new Uint8Array(bytes).buffer }); }
  static fromLatin1(text: string): Secret { return Secret.of(Buffer.from(text, "latin1")); }
  static fromUTF8(text: string): Secret { return Secret.of(Buffer.from(text, "utf8")); }
  static fromBase32(text: string): Secret { return Secret.of(base32Decode(text)); }
  static fromHex(text: string): Secret { return Secret.of(hexDecode(text)); }
  get buffer(): ArrayBufferLike { return this.bytes.buffer; }
  get latin1(): string { return Buffer.from(this.bytes).toString("latin1"); }
  get utf8(): string { return Buffer.from(this.bytes).toString("utf8"); }
  get base32(): string { return base32Encode(this.bytes); }
  get hex(): string { return Buffer.from(this.bytes).toString("hex").toUpperCase(); }
}

interface Account { issuer?: string; label?: string; issuerInLabel?: boolean; secret?: Secret | string; algorithm?: string; digits?: number; hmac?: Hmac }
interface Check { token: string; window?: number; afterCounter?: number | null }
interface Key { secret: Secret | string; algorithm?: string; digits?: number; hmac?: Hmac }

const secretOf = (secret: Secret | string): Secret => typeof secret === "string" ? Secret.fromBase32(secret) : secret;

const uriOf = (type: string, otp: HOTP | TOTP, last: string): string => {
  const e = encodeURIComponent, issuer = otp.issuer.length > 0 ? `issuer=${e(otp.issuer)}&` : "";
  const prefix = issuer !== "" && otp.issuerInLabel ? `${e(otp.issuer)}:` : "";
  return `otpauth://${type}/${prefix}${e(otp.label)}?${issuer}secret=${e(otp.secret.base32)}&algorithm=${e(otp.algorithm)}&digits=${e(otp.digits)}&${last}`;
};

export class HOTP {
  issuer: string;
  label: string;
  issuerInLabel: boolean;
  secret: Secret;
  algorithm: string;
  digits: number;
  counter: number;
  hmac: Hmac | undefined;
  constructor({ issuer = "", label = "OTPAuth", issuerInLabel = true, secret = new Secret(), algorithm = "SHA1", digits = 6, counter = 0, hmac }: Account & { counter?: number } = {}) {
    this.issuer = issuer;
    this.label = label;
    this.issuerInLabel = issuerInLabel;
    this.secret = secretOf(secret);
    this.algorithm = hmac ? algorithm : canonicalizeAlgorithm(algorithm);
    this.digits = digits;
    this.counter = counter;
    this.hmac = hmac;
  }
  static generate({ secret, algorithm = "SHA1", digits = 6, counter = 0, hmac = hmacDigest }: Key & { counter?: number }): string {
    const digest = hmac(algorithm, secretOf(secret).bytes, uintDecode(counter));
    if (digest.byteLength < 19) throw new TypeError("Return value must be at least 19 bytes");
    const byteAt = (at: number): number => digest[at] ?? 0, at = byteAt(digest.byteLength - 1) & 15;
    const code = ((byteAt(at) & 127) << 24 | byteAt(at + 1) << 16 | byteAt(at + 2) << 8 | byteAt(at + 3)) % 10 ** digits;
    return code.toString().padStart(digits, "0");
  }
  generate({ counter = this.counter++ }: { counter?: number } = {}): string {
    return HOTP.generate({ secret: this.secret, algorithm: this.algorithm, digits: this.digits, counter, hmac: this.hmac });
  }
  static validate({ token, secret, algorithm, digits = 6, counter = 0, window = 1, afterCounter, hmac }: Key & Check & { counter?: number }): number | null {
    if (token.length !== digits || !/^\d+$/.test(token)) return null;
    const after = afterCounter ?? -Infinity;
    const matches = (at: number): boolean => at > after &&
      timingSafeEqual(Buffer.from(token), Buffer.from(HOTP.generate({ secret, algorithm, digits, counter: at, hmac })));
    if (matches(counter)) return 0;
    for (let i = 1; i <= window; ++i) {
      if (matches(counter - i)) return -i;
      if (matches(counter + i)) return i;
    }
    return null;
  }
  validate({ token, counter = this.counter, window, afterCounter }: Check & { counter?: number }): number | null {
    return HOTP.validate({ token, secret: this.secret, algorithm: this.algorithm, digits: this.digits, counter, window, afterCounter, hmac: this.hmac });
  }
  toString(): string { return uriOf("hotp", this, `counter=${encodeURIComponent(this.counter)}`); }
}

export class TOTP {
  issuer: string;
  label: string;
  issuerInLabel: boolean;
  secret: Secret;
  algorithm: string;
  digits: number;
  period: number;
  hmac: Hmac | undefined;
  constructor({ issuer = "", label = "OTPAuth", issuerInLabel = true, secret = new Secret(), algorithm = "SHA1", digits = 6, period = 30, hmac }: Account & { period?: number } = {}) {
    this.issuer = issuer;
    this.label = label;
    this.issuerInLabel = issuerInLabel;
    this.secret = secretOf(secret);
    this.algorithm = hmac ? algorithm : canonicalizeAlgorithm(algorithm);
    this.digits = digits;
    this.period = period;
    this.hmac = hmac;
  }
  static counter({ period = 30, timestamp = Date.now() }: { period?: number; timestamp?: number } = {}): number { return Math.floor(timestamp / 1000 / period); }
  static remaining({ period = 30, timestamp = Date.now() }: { period?: number; timestamp?: number } = {}): number { return period * 1000 - timestamp % (period * 1000); }
  static generate({ secret, algorithm, digits, period, timestamp, hmac }: Key & { period?: number; timestamp?: number }): string {
    return HOTP.generate({ secret, algorithm, digits, counter: TOTP.counter({ period, timestamp }), hmac });
  }
  static validate({ token, secret, algorithm, digits, period, timestamp, window, afterCounter, hmac }: Key & Check & { period?: number; timestamp?: number }): number | null {
    return HOTP.validate({ token, secret, algorithm, digits, counter: TOTP.counter({ period, timestamp }), window, afterCounter, hmac });
  }
  counter({ timestamp }: { timestamp?: number } = {}): number { return TOTP.counter({ period: this.period, timestamp }); }
  remaining({ timestamp }: { timestamp?: number } = {}): number { return TOTP.remaining({ period: this.period, timestamp }); }
  generate({ timestamp }: { timestamp?: number } = {}): string {
    return TOTP.generate({ secret: this.secret, algorithm: this.algorithm, digits: this.digits, period: this.period, timestamp, hmac: this.hmac });
  }
  validate({ token, timestamp, window, afterCounter }: Check & { timestamp?: number }): number | null {
    return TOTP.validate({ token, secret: this.secret, algorithm: this.algorithm, digits: this.digits, period: this.period, timestamp, window, afterCounter, hmac: this.hmac });
  }
  toString(): string { return uriOf("totp", this, `period=${encodeURIComponent(this.period)}`); }
}

const OTP_URI = /^otpauth:\/\/([ht]otp)\/(.+)\?([A-Z0-9.~_-]+=[^?&]*(?:&[A-Z0-9.~_-]+=[^?&]*)*)$/i;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const ALGORITHM = /^SHA(?:1|224|256|384|512|3-224|3-256|3-384|3-512)$/i, CUSTOM_ALGORITHM = /^[A-Z0-9]+(?:[_-][A-Z0-9]+)*$/i;
const POSITIVE = /^\+?[1-9]\d*$/;

interface Parameters { secret?: string; issuer?: string; algorithm?: string; digits?: string; counter?: string; period?: string }

const parametersOf = (query: string): Parameters => {
  const found: Parameters = {};
  for (const one of query.split("&")) {
    const at = one.indexOf("="), value = decodeURIComponent(one.slice(at + 1));
    switch (decodeURIComponent(one.slice(0, at)).toLowerCase()) {
      case "secret": found.secret = value; break;
      case "issuer": found.issuer = value; break;
      case "algorithm": found.algorithm = value; break;
      case "digits": found.digits = value; break;
      case "counter": found.counter = value; break;
      case "period": found.period = value; break;
    }
  }
  return found;
};

export class URI {
  static parse(uri: string, { hmac }: { hmac?: Hmac } = {}): HOTP | TOTP {
    const [, kind, path, query] = OTP_URI.exec(uri) ?? [];
    if (kind === undefined || path === undefined || query === undefined || LONE_SURROGATE.test(uri)) throw new URIError("Invalid URI format");
    const type = kind.toLowerCase(), names = path.split(/(?::|%3A) *(.+)/i, 2).map((one) => decodeURIComponent(one)), given = parametersOf(query);
    let counter = 0, period: number | undefined;
    if (type === "hotp") {
      counter = Number.parseInt(given.counter ?? "", 10);
      if (!/^[+-]?\d+$/.test(given.counter ?? "") || !Number.isSafeInteger(counter)) throw new TypeError("Missing or invalid 'counter' parameter");
    } else if (given.period !== undefined) {
      period = Number.parseInt(given.period, 10);
      if (!POSITIVE.test(given.period) || !Number.isSafeInteger(period)) throw new TypeError("Invalid 'period' parameter");
    }
    const named = names.length === 2, label = named ? names[1] : names[0];
    let issuer = given.issuer, issuerInLabel = true;
    if (named && (issuer === undefined || issuer === "")) issuer = names[0];
    else if (named ? names[0] === "" : issuer !== undefined && issuer !== "") issuerInLabel = false;
    const secret = given.secret;
    if (secret === undefined || !/^[2-7A-Z]{2,}=*$/i.test(secret)) throw new TypeError("Missing or invalid 'secret' parameter");
    const algorithm = given.algorithm;
    if (algorithm !== undefined && !(hmac ? CUSTOM_ALGORITHM : ALGORITHM).test(algorithm)) throw new TypeError("Invalid 'algorithm' parameter");
    let digits: number | undefined;
    if (given.digits !== undefined) {
      digits = Number.parseInt(given.digits, 10);
      if (!POSITIVE.test(given.digits) || digits > 10) throw new TypeError("Invalid 'digits' parameter");
    }
    return type === "hotp"
      ? new HOTP({ issuer, label, issuerInLabel, secret, algorithm, digits, counter, hmac })
      : new TOTP({ issuer, label, issuerInLabel, secret, algorithm, digits, period, hmac });
  }
  static stringify(otp: HOTP | TOTP): string { return otp.toString(); }
}

export const version = "9.6.0";
