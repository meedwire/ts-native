import { console } from "native:console";
import "native:string";
import { Bytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";

function rejects(bytes: Bytes, start: number, end: number): void {
  let failed = false;
  try { bytes.ascii(start, end); } catch { failed = true; }
  if (!failed) throw new Error("BYTE_TEXT_RANGE_ACCEPTED");
}

const bytes = new Bytes(16384);
try {
  for (let i = 0; i < 16384; i++) bytes.push(i % 256);
  const text = bytes.ascii(0, bytes.length);
  if (text.byteLength !== 16384) throw new Error("BYTE_TEXT_LENGTH");
  for (let i = 0; i < text.byteLength; i++) {
    if (text.byteAt(i) !== i % 256) throw new Error("BYTE_TEXT_OCTET");
  }
  if (bytes.ascii(0, 0) !== "" || bytes.ascii(61, 67) !== "=>?@AB") throw new Error("BYTE_TEXT_SLICE");
  rejects(bytes, -1, 0); rejects(bytes, 0, 16385); rejects(bytes, 0.5, 1);
  rejects(bytes, NaN, 0); rejects(bytes, 0, Infinity);
} finally { bytes.close(); }
console.log("HTTP_BYTES_TEXT_PASS");
