import { console } from "native:console";
import { Bytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import { constantTimeEqual, fromHex, wipe, zeroBytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto";
import { deriveSecret, hkdfExpand, hkdfExpandLabel, hkdfExtract, trafficIv, trafficKey } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls13/key-schedule";

function expectHex(actual: Bytes, hex: string, label: string): void {
  const expected = fromHex(hex);
  try { if (!constantTimeEqual(actual, expected)) throw new Error(label); }
  finally { wipe(actual); expected.close(); }
}

function expectReject(action: () => void, code: string): void {
  let rejected = false;
  try { action(); }
  catch (error) {
    if (error instanceof Error && error.message === code) rejected = true;
    else throw error;
  }
  if (!rejected) throw new Error("TLS13_EXPECTED_REJECTION_" + code);
}

function run(): void {
  // RFC 5869 Appendix A.1, SHA-256.
  const ikm = fromHex("0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b");
  const salt = fromHex("000102030405060708090a0b0c");
  const info = fromHex("f0f1f2f3f4f5f6f7f8f9");
  const prk = hkdfExtract(salt, ikm);
  try {
    const expectedPrk = fromHex("077709362c2e32df0ddc3f0dc47bba6390b6c73bb50f9c3122ec844ad7c2b3e5");
    try { if (!constantTimeEqual(prk, expectedPrk)) throw new Error("RFC5869_EXTRACT"); }
    finally { expectedPrk.close(); }
    expectHex(hkdfExpand(prk, info, 42),
      "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865",
      "RFC5869_EXPAND");
    expectReject(() => { const out = hkdfExpand(prk, info, 8161); out.close(); }, "TLS13_HKDF_LENGTH");
  } finally { wipe(prk); ikm.close(); salt.close(); info.close(); }

  // RFC 8448 Section 5, zero-length transcript hash and the "derived" label.
  const earlySecret = fromHex("33ad0a1c607ec03b09e6cd9893680ce210adf300aa1f2660e1b22e10f170f92a");
  const emptyHash = fromHex("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  const emptyMessages = zeroBytes(0);
  try {
    expectHex(hkdfExpandLabel(earlySecret, "derived", emptyHash, 32),
      "6f2615a108c702c5678f54fc9dbab69716c076189c48250cebeac3576c3611ba",
      "RFC8448_DERIVED_LABEL");
    expectHex(deriveSecret(earlySecret, "derived", emptyMessages),
      "6f2615a108c702c5678f54fc9dbab69716c076189c48250cebeac3576c3611ba",
      "RFC8448_DERIVED_SECRET");
    const key = trafficKey(earlySecret);
    const iv = trafficIv(earlySecret);
    try { if (key.length !== 16 || iv.length !== 12) throw new Error("TLS13_TRAFFIC_LENGTH"); }
    finally { wipe(key); wipe(iv); }
    expectReject(() => { const out = hkdfExpandLabel(earlySecret, "não ascii", emptyHash, 32); out.close(); }, "TLS13_LABEL_ASCII");
    expectReject(() => { const out = hkdfExpandLabel(earlySecret, "derived", emptyHash, 8161); out.close(); }, "TLS13_LABEL_LENGTH");
  } finally { wipe(earlySecret); emptyHash.close(); emptyMessages.close(); }
  console.log("TLS13_KEY_SCHEDULE_PASS");
}

run();
