// ECDSA P-256/SHA-256 signing (tls/p256.ts): the RFC 6979 appendix A.2.5 vectors ("sample" and "test": nonce k, r, s, and
// the exact DER bytes), a verification round trip over many messages (high bit of s on and off), range checks of the private
// scalar and the refusal of another curve. Any mismatch prints MISMATCH and exits 1.
import { console } from "native:console";
import "native:string";
import { Bytes, bytesFromText } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import { fromHex, sha256 } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto";
import { EcP256PrivateKey, isEcPkcs8, parseEcPrivateKeyDer, rfc6979NonceP256, verifyEcdsaP256Sha256 } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/p256";

const PRIVATE = "c9afa9d845ba75166b5c215767b1d6934e50c3db36e89b127b8a622b120f6721";
const PUBLIC_X = "60fed4ba255a9d31c961eb74c6356d68c049b8923b61fa6ce669622e60f29fb6";
const PUBLIC_Y = "7903fe1008b8bc99a41ae9e95628bc64f2f1b20c2d7e9f5177a3c294d4462299";
const SPKI = "3059301306072a8648ce3d020106082a8648ce3d030107034200" + "04" + PUBLIC_X + PUBLIC_Y;
const ORDER = "ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551";
const P384_PKCS8 = "3081b6020100301006072a8648ce3d020106052b8104002204819e30819b02010104307707ee1ee02d4e53119fb6410819bfd20ae97350ffe213de34081ebe07a5963b82d3efa4fcb0c5a2c0e00652cb999b22a1640362000484e3779f318982ffb4f1f747a50c60449159ce52be1990c66b97f72a7bccdf572fbe3266b23e1478e808772deb0c08d57e274786d79c3421827cbaa6acb8c37a76b5352cd6cd61f5bbfa1474c286a395d269bc730fbfbc259c63a5cf2c47d725";
let failures = 0;

function hex(bytes: Bytes): string {
  let out = "";
  const digits = "0123456789abcdef";
  for (let i = 0; i < bytes.length; i++) out += digits.charAt(bytes.at(i) >>> 4) + digits.charAt(bytes.at(i) & 15);
  return out;
}
function check(label: string, ok: boolean): void {
  console.log((ok ? "ok " : "MISMATCH ") + label);
  if (!ok) failures++;
}
function throwsWith(code: string, run: () => void): boolean {
  try { run(); } catch (error) { return error instanceof Error && error.message === code; }
  return false;
}

function vector(message: string, k: string, r: string, s: string, der: string): void {
  const secret = fromHex(PRIVATE);
  const key = new EcP256PrivateKey(secret);
  const text = bytesFromText(message);
  const digest = sha256(text);
  const nonce = rfc6979NonceP256(secret, digest);
  const signature = key.sign(text);
  const spki = fromHex(SPKI);
  check(message + " nonce k", hex(nonce) === k);
  check(message + " DER = r, s of the RFC", hex(signature) === der);
  check(message + " r and s", der.indexOf(r) > 0 && der.indexOf(s) > 0);
  check(message + " verifies", verifyEcdsaP256Sha256(spki, text, signature));
  check(message + " second signature identical (deterministic)", hex(key.sign(text)) === hex(signature));
  check(message + " public point matches", key.matchesSpki(spki));
  key.close(); secret.close(); text.close(); digest.close(); nonce.close(); signature.close(); spki.close();
}

function roundTrip(): void {
  const secret = fromHex(PRIVATE);
  const key = new EcP256PrivateKey(secret);
  const spki = fromHex(SPKI);
  let high = 0; let low = 0;
  for (let i = 0; i < 48; i++) {
    const message = bytesFromText("message number " + i);
    const signature = key.sign(message);
    if (signature.at(4) === 0) high++; else low++;
    check("round trip " + i, verifyEcdsaP256Sha256(spki, message, signature));
    const other = bytesFromText("message number " + i + "!");
    check("wrong message " + i + " rejected", !verifyEcdsaP256Sha256(spki, other, signature));
    message.close(); other.close(); signature.close();
  }
  check("both DER shapes seen (r with and without the 0x00 prefix)", high > 0 && low > 0);
  key.close(); secret.close(); spki.close();
}

function ranges(): void {
  const zero = fromHex("0000000000000000000000000000000000000000000000000000000000000000");
  const order = fromHex(ORDER);
  const one = fromHex("01");
  check("d = 0 refused", throwsWith("P256_PRIVATE_RANGE", (): void => { new EcP256PrivateKey(zero); }));
  check("d = n refused", throwsWith("P256_PRIVATE_RANGE", (): void => { new EcP256PrivateKey(order); }));
  const smallest = new EcP256PrivateKey(one);
  smallest.close();
  check("d = 1 accepted", true);
  const wrongSpki = fromHex(SPKI);
  const secret = fromHex(PRIVATE);
  const key = new EcP256PrivateKey(one);
  check("another key does not match the certificate point", !key.matchesSpki(wrongSpki));
  key.close(); zero.close(); order.close(); one.close(); wrongSpki.close(); secret.close();
}

function curves(): void {
  const der = fromHex(P384_PKCS8);
  check("PKCS#8 id-ecPublicKey recognised", isEcPkcs8(der));
  check("P-384 refused with P256_CURVE_UNSUPPORTED", throwsWith("P256_CURVE_UNSUPPORTED", (): void => { parseEcPrivateKeyDer(der); }));
  der.close();
}

vector("sample", "a6e3c57dd01abe90086538398355dd4c3b17aa873382b0f24d6129493d8aad60",
  "efd48b2aacb6a8fd1140dd9cd45e81d69d2c877b56aaf991c34d0ea84eaf3716", "f7cb1c942d657c41d436c7a1b6e29f65f3e900dbb9aff4064dc4ab2f843acda8",
  "3046022100efd48b2aacb6a8fd1140dd9cd45e81d69d2c877b56aaf991c34d0ea84eaf3716022100f7cb1c942d657c41d436c7a1b6e29f65f3e900dbb9aff4064dc4ab2f843acda8");
vector("test", "d16b6ae827f17175e040871a1c7ec3500192c4c92677336ec2537acaee0008e0",
  "f1abb023518351cd71d881567b1ea663ed3efcf6c5132b354f28d3b0b7d38367", "019f4113742a2b14bd25926b49c649155f267e60d3814b4c0cc84250e46f0083",
  "3045022100f1abb023518351cd71d881567b1ea663ed3efcf6c5132b354f28d3b0b7d383670220019f4113742a2b14bd25926b49c649155f267e60d3814b4c0cc84250e46f0083");
roundTrip();
ranges();
curves();
console.log(failures === 0 ? "ecdsa p256 signing: all vectors match" : "ecdsa p256 signing: FAILURES " + failures);
if (failures !== 0) throw new Error("ECDSA_P256_SIGNING_MISMATCH");
