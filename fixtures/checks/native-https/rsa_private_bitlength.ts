/** Every first-byte value checks the fixed-work RSA integer-width helper. */
import "native:string";
import { console } from "native:console";
import { foreign, type i32, type ptr } from "native:ffi";
import { Bytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import { integerBitLengthRaw } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/rsa-owner-raw";

const callBitLength = foreign.indirect<(input: ptr, start: i32, end: i32) => i32>();
const bitLengthAddress = foreign.addressOf(integerBitLengthRaw);

export function runRsaPrivateBitLength(expected: string): void {
  if (expected.length !== 256) throw new Error("RSA_BIT_LENGTH_VECTOR");
  const bytes = new Bytes(4);
  try {
    bytes.push(255);
    bytes.push(0);
    bytes.push(0);
    bytes.push(0);
    for (let first = 0; first < 256; first++) {
      const width = expected.byteAt(first) - 48;
      bytes.length = 2;
      bytes.push(first);
      const oneByte = callBitLength(bitLengthAddress, bytes.data, 2, 3);
      if (oneByte !== width) throw new Error("RSA_BIT_LENGTH_SINGLE_" + first);
      bytes.length = 1;
      bytes.push(first);
      bytes.push(0);
      bytes.push(0);
      if (callBitLength(bitLengthAddress, bytes.data, 1, 4) !== width + 16) {
        throw new Error("RSA_BIT_LENGTH_PADDED_" + first);
      }
    }
  } finally { bytes.close(); }
  console.log("RSA_PRIVATE_BIT_LENGTH_NATIVE_PASS");
}
