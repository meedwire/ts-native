import { console } from "native:console";
import { foreign, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
import { rawImportedAdd, rawImportedAddress, rawImportedWrite3 } from "./abi_raw_import_kernel";
import { zeroBytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto";

const invoke = foreign.indirect<(left: i32, right: i32) => i32>();
const address = foreign.addressOf(rawImportedAdd);
const small = invoke(address, 9, 11);
const large = invoke(address, 700000000, 11);
const roundtrip = foreign.indirect<(address: ptr) => ptr>();
const pointer = roundtrip(foreign.addressOf(rawImportedAddress), address);
const pointerMatches = mem.addr(pointer) === address ? 1 : 0;
const write3 = foreign.indirect<(left: ptr, right: ptr, output: ptr) => void>();
const left = zeroBytes(6, "erase");
const right = zeroBytes(6, "erase");
const output = zeroBytes(6, "erase");
try {
  mem.writeU16(left.data, 0, 65534);
  mem.writeU16(left.data, 2, 1000);
  mem.writeU16(left.data, 4, 2222);
  mem.writeU16(right.data, 0, 1);
  mem.writeU16(right.data, 2, 2);
  mem.writeU16(right.data, 4, 3);
  write3(foreign.addressOf(rawImportedWrite3), left.data, right.data, output.data);
  console.log("ABI_RAW_IMPORT_PASS small=" + small + " large=" + large + " pointer=" + pointerMatches + " write=" + mem.readU16(output.data, 0) + "," + mem.readU16(output.data, 2) + "," + mem.readU16(output.data, 4));
} finally {
  output.close();
  right.close();
  left.close();
}
