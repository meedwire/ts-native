import { console } from "native:console";
import { Bytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import { constantTimeEqual, fromHex, wipe, zeroBytes, setByte } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto";
import { x25519, x25519Base } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls13/x25519";

function expectHex(actual: Bytes, expectedHex: string, label: string): void {
  const expected = fromHex(expectedHex);
  try { if (!constantTimeEqual(actual, expected)) throw new Error(label); }
  finally { wipe(actual); expected.close(); }
}

function expectRejected(scalar: Bytes, point: Bytes, code: string): void {
  let rejected = false;
  try { const result = x25519(scalar, point); wipe(result); }
  catch (error) {
    if (!(error instanceof Error) || error.message !== code) throw error;
    rejected = true;
  }
  if (!rejected) throw new Error("TLS_X25519_REJECT_EXPECTED");
}

const scalar1 = fromHex("a546e36bf0527c9d3b16154b82465edd62144c0ac1fc5a18506a2244ba449ac4");
const point1 = fromHex("e6db6867583030db3594c1a424b15f7c726624ec26b3353b10a903a6d0ab1c4c");
const scalar2 = fromHex("4b66e9d4d1b4673c5ad22691957d6af5c11b6421e0ea01d42ca4169e7918ba0d");
const point2 = fromHex("e5210f12786811d3f4b7959d0538ae2c31dbe7106fc03c3efc4cd549c715a493");
const alice = fromHex("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a");
const bob = fromHex("5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb");
const alicePublic = fromHex("8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a");
const bobPublic = fromHex("de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f");
const noncanonicalBase = fromHex("f6ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f");
const highBitBase = zeroBytes(32);
const iterationBase = zeroBytes(32);
const lowOrder = zeroBytes(32);
const short = zeroBytes(31);
try {
  setByte(iterationBase, 0, 9);
  expectHex(x25519(iterationBase, iterationBase), "422c8e7a6227d7bca1350b3e2bb7279f7897b87bb6854b783c60e80311ae3079", "RFC7748_ITERATION_1");
  expectHex(x25519(scalar1, point1), "c3da55379de9c6908e94ea4df28d084f32eccf03491c71f754b4075577a28552", "RFC7748_VECTOR_1");
  expectHex(x25519(scalar2, point2), "95cbde9476e8907d7aade45cb4b873f88b595a68799fa152e6f8f7647aac7957", "RFC7748_VECTOR_2");
  expectHex(x25519Base(alice), "8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a", "RFC7748_ALICE_PUBLIC");
  expectHex(x25519Base(bob), "de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f", "RFC7748_BOB_PUBLIC");
  expectHex(x25519(alice, bobPublic), "4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742", "RFC7748_ALICE_SHARED");
  expectHex(x25519(bob, alicePublic), "4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742", "RFC7748_BOB_SHARED");
  expectHex(x25519(alice, noncanonicalBase), "8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a", "RFC7748_NONCANONICAL_U");
  setByte(highBitBase, 0, 9); setByte(highBitBase, 31, 128);
  expectHex(x25519(alice, highBitBase), "8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a", "RFC7748_U_HIGH_BIT");
  expectRejected(alice, lowOrder, "TLS_X25519_LOW_ORDER");
  expectRejected(short, bobPublic, "TLS_X25519_LENGTH");
  expectRejected(alice, short, "TLS_X25519_LENGTH");
  if (alice.data === 0 || bob.data === 0 || alice.at(0) !== 0x77 || bob.at(0) !== 0x5d) {
    throw new Error("TLS_X25519_BORROWED_SECRET");
  }
  console.log("TLS13_X25519_VECTORS_PASS");
} finally {
  wipe(scalar1); wipe(point1); wipe(scalar2); wipe(point2);
  wipe(alice); wipe(bob); alicePublic.close(); bobPublic.close();
  noncanonicalBase.close(); highBitBase.close(); iterationBase.close(); lowOrder.close(); short.close();
}
