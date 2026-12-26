import { console } from "native:console";
import { bytesFromText } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import { constantTimeEqual, fromHex, setByte, wipe } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto";
import { finishedData, verifyFinished } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls13/finished";

function run(): void {
  // RFC 8448 Section 3 server handshake traffic secret and finished key.
  // Expected MAC for transcript "abc" comes from independent Node HMAC.
  const secret = fromHex("b67b7d690cc16c4e75e54213cb2d37b4e9c912bcded9105d42befd59d391ad38");
  const transcript = bytesFromText("abc");
  const expected = fromHex("c0d042eaa30c7fb9b82b769be13b0e4bfc7847de475e1b32b83fe49d2d0a23b3");
  try {
    const computed = finishedData(secret, transcript);
    try { if (!constantTimeEqual(computed, expected)) throw new Error("TLS13_FINISHED_NODE_VECTOR"); }
    finally { wipe(computed); }
    verifyFinished(secret, transcript, expected);
    setByte(expected, 0, expected.at(0) ^ 1);
    let rejected = false;
    try { verifyFinished(secret, transcript, expected); }
    catch (error) {
      if (error instanceof Error && error.message === "TLS13_FINISHED_VERIFY") rejected = true;
      else throw error;
    }
    if (!rejected) throw new Error("TLS13_FINISHED_TAMPER_ACCEPTED");
  } finally { wipe(secret); transcript.close(); expected.close(); }
  console.log("TLS13_FINISHED_PASS");
}

run();
