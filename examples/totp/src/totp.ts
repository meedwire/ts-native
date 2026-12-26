// The codes of RFC 6238, made by `otpauth`: the key and the time go in, digits come out.
import "native:string";
import { Secret, TOTP } from "@meedwire/otpauth";

export type Algorithm = "SHA1" | "SHA256" | "SHA512";
export interface Key { secret: string; digits: number; period: number; algorithm: Algorithm }

// A key without what people put in it to read it better.
export function plainSecret(secret: string): string { return secret.toUpperCase().replaceAll(" ", "").replaceAll("-", "").replaceAll("=", ""); }
// A key as people write it (base32, with or without spaces); `undefined` when it is not one.
export function keyOf(secret: string): Secret | undefined {
  try {
    const key = Secret.fromBase32(plainSecret(secret));
    return key.bytes.length === 0 ? undefined : key;
  } catch { return undefined; }
}

// The code of a second of the clock, or `undefined` when the key is not one.
export function codeAt({ secret, algorithm, digits, period }: Key, seconds: number): string | undefined {
  const key = keyOf(secret);
  return key === undefined ? undefined : TOTP.generate({ secret: key, algorithm, digits, period, timestamp: seconds * 1000 });
}

export function secondsLeft(period: number, seconds: number): number { return TOTP.remaining({ period, timestamp: seconds * 1000 }) / 1000; }
export function spaced(code: string): string {
  const half = Math.floor(code.length / 2);
  return code.slice(0, half) + " " + code.slice(half);
}
export function algorithmNamed(name: string): Algorithm | undefined {
  const plain = name.toUpperCase().replaceAll("-", "").replace("HMAC", "");
  return plain === "SHA1" || plain === "SHA256" || plain === "SHA512" ? plain : undefined;
}
