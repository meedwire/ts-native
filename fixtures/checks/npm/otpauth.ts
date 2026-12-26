// The expected lines are what otpauth 9.6.0 of npm prints for this same program in Node 22. Not here: a secret with a letter that is not ASCII, whose error message differs (KNOWN_ISSUES §260).
import { console } from "native:console";
import { HOTP, Secret, TOTP, URI, version } from "@meedwire/otpauth";

const attempt = (name: string, run: () => string): void => {
  try { console.log(name, run()); } catch (error) { console.log(name, error instanceof Error ? `${error.name}: ${error.message}` : "?"); }
};
console.log(version);
// RFC 4226, appendix D.
const rfc = Secret.fromLatin1("12345678901234567890"), hotp = new HOTP({ secret: rfc });
for (let i = 0; i < 10; i++) console.log("4226", i, hotp.generate());
// RFC 6238, appendix B.
const seeds = [["SHA1", "12345678901234567890"], ["SHA256", "12345678901234567890123456789012"], ["SHA512", "1234567890123456789012345678901234567890123456789012345678901234"]];
for (const [algorithm, seed] of seeds) {
  const totp = new TOTP({ algorithm, digits: 8, secret: Secret.fromLatin1(seed) });
  for (const time of [59, 1111111109, 1111111111, 1234567890, 2000000000, 20000000000]) console.log("6238", algorithm, time, totp.generate({ timestamp: time * 1000 }), totp.counter({ timestamp: time * 1000 }), totp.remaining({ timestamp: time * 1000 + 7 }));
  const token = totp.generate({ timestamp: 1700000000000 });
  for (const shift of [-90, -60, -30, 0, 30, 60, 90]) console.log("validate", algorithm, shift, totp.validate({ token, timestamp: 1700000000000 + shift * 1000 }), totp.validate({ token, timestamp: 1700000000000 + shift * 1000, window: 2, afterCounter: 56666665 }));
  console.log(totp.validate({ token: "1234567", timestamp: 0 }), totp.validate({ token: "abcdefgh", timestamp: 0 }), totp.toString());
}
for (const counter of [255, 256, 4294967295, 4294967296, 9007199254740991]) console.log("counter", counter, HOTP.generate({ secret: "JBSWY3DPEHPK3PXP", counter, digits: 10 }));
console.log(HOTP.validate({ token: hotp.generate({ counter: 5 }), secret: rfc, counter: 4 }), TOTP.generate({ secret: "JBSWY3DPEHPK3PXP", timestamp: 1700000000000 }));
for (const text of ["JBSW Y3DP ehpk3pxp", "JBSWY3DPEHPK3PXP====", "MZXW6YTBOI", "", "A", "JBSW1"]) attempt(`base32 [${text}]`, () => { const one = Secret.fromBase32(text); return `${one.hex} ${one.base32} ${one.bytes.length}`; });
for (const text of ["48656c6c6f", "DE AD be ef", "", "0g", "ABC", "x"]) attempt(`hex [${text}]`, () => { const one = Secret.fromHex(text); return `${one.hex} ${one.base32} ${one.bytes.length}`; });
for (const text of ["olá, 世界 🚀", "abc", ""]) attempt(`text [${text}]`, () => { const one = Secret.fromUTF8(text), two = Secret.fromLatin1(text); return `${one.hex} ${one.utf8} ${two.hex} ${one.buffer.byteLength}`; });
console.log(new Secret().bytes.length, new Secret({ size: 7 }).bytes.length, new Secret().hex === new Secret().hex);
for (const algorithm of ["sha1", "SHA-1", "SSL3-SHA1", "SHA2-256", "sha512", "sha-384", "MD5", "SHA3-256", ""]) attempt(`algorithm [${algorithm}]`, () => new TOTP({ algorithm, secret: rfc }).algorithm);
const key = "secret=JBSWY3DPEHPK3PXP";
for (const uri of [
  `otpauth://totp/ACME:Alice%20B?issuer=ACME&${key}&algorithm=SHA512&digits=8&period=60`, `otpauth://hotp/Bob?${key}&counter=3`, `otpauth://totp/ACME%3A%20%C3%A9?${key}`,
  `otpauth://totp/:Alice?${key}&issuer=X`, `otpauth://totp/Alice?${key}&issuer=X%26Y`, `OTPAUTH://TOTP/a:b:c?SECRET=jbswy3dpehpk3pxp&Issuer=`, `otpauth://totp/a?${key}&secret=MZXW6YTB&other=1&__proto__=2`,
  `otpauth://totp/a?${key}&issuer=a=b`, `otpauth://hotp/a?${key}`, `otpauth://hotp/a?${key}&counter=1.5`, `otpauth://hotp/a?${key}&counter=-1`, `otpauth://totp/a?${key}&period=0`, `otpauth://totp/a?${key}&period=+30`,
  `otpauth://totp/a?${key}&digits=11`, `otpauth://totp/a?${key}&digits=x`, `otpauth://totp/a?${key}&algorithm=MD5`, `otpauth://totp/a?secret=1`, "otpauth://totp/a?issuer=b", "otpauth://xotp/a?secret=AB", "http://x", "", `otpauth://totp/%?${key}`, `otpauth://totp/a?${key}&issuer=%E0`,
]) attempt(`uri [${uri}]`, () => { const one = URI.parse(uri); return `${one.issuer}|${one.label}|${one.issuerInLabel}|${one.algorithm}|${one.digits}|${one instanceof TOTP ? `p${one.period}` : `c${one.counter}`}|${one.secret.base32}|${URI.stringify(one)}`; });
const custom = new TOTP({ secret: rfc, algorithm: "MINE", hmac: (name, bytes, message) => new Uint8Array(20).fill(name.length + bytes.length + message[7]) });
console.log(custom.algorithm, custom.generate({ timestamp: 59000 }), custom.validate({ token: custom.generate({ timestamp: 59000 }), timestamp: 59000 }));
attempt("short", () => HOTP.generate({ secret: rfc, hmac: () => new Uint8Array(4) }));
attempt("custom uri", () => URI.parse(`otpauth://totp/a?${key}&algorithm=MY_ALG`, { hmac: () => new Uint8Array(20) }).toString());
console.log("OTPAUTH_DONE");
