/** Secret-derived hash buffers: multiblock, long-key, and failed-growth paths. */
import { console } from "native:console";
import { mem } from "native:mem";
import { Bytes, bytesFromText, MAX_BYTES } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import { constantTimeEqual, fromHex, hmacSha256, sha256 } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto";

function expectHex(actual: Bytes, expectedText: string, label: string): void {
  const expected = fromHex(expectedText);
  try {
    if (!constantTimeEqual(actual, expected)) throw new Error(label);
  } finally { actual.close(); expected.close(); }
}

function expectError(operation: () => void, code: string): void {
  let caught = false;
  try { operation(); }
  catch (error) {
    if (error instanceof Error && error.message === code) caught = true;
    else throw error;
  }
  if (!caught) throw new Error("SECRET_HASH_MISSING_" + code);
}

const longInput = new Bytes(119, "erase");
const longKey = new Bytes(131, "erase");
const message = bytesFromText("Test Using Larger Than Block-Size Key - Hash Key First");
try {
  for (let i = 0; i < 119; i++) longInput.push(0xA5);
  expectHex(sha256(longInput), "d4f197a1127980fe239c189bab09428d00de243c790ea7cad66f03928d992c89", "SECRET_SHA_MULTIBLOCK");
  for (let i = 0; i < 131; i++) longKey.push(0xAA);
  expectHex(hmacSha256(longKey, message), "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54", "SECRET_HMAC_LONG_KEY");
} finally { longInput.close(); longKey.close(); message.close(); }

// SHA padding must grow the copy and reject the 1 MiB bound. The caller keeps
// ownership of input; the secret temporary is released by sha256's finally.
const tooLong = new Bytes(MAX_BYTES, "erase");
try {
  mem.fill(tooLong.data, 0xA5, MAX_BYTES);
  tooLong.length = MAX_BYTES;
  expectError((): void => { const result = sha256(tooLong); result.close(); }, "HTTP_BODY_LIMIT");
  if (tooLong.data === 0 || tooLong.length !== MAX_BYTES) throw new Error("SECRET_SHA_INPUT_OWNERSHIP");
} finally { tooLong.close(); }

console.log("SECRET_HASH_OWNER_PASS");
