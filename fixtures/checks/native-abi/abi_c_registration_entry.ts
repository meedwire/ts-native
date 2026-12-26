import { console } from "native:console";
import { foreign, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
import { zeroBytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto";
import { registeredAdd, registeredAddress, registeredSignBit, registeredWrite3 } from "./abi_c_registration_kernel";

const add = foreign.indirect<(left: i32, right: i32) => i32>();
const addAddress = foreign.addressOf(registeredAdd);
const small = add(addAddress, 9, 11);
const large = add(addAddress, 700000000, 11);
const identity = foreign.indirect<(address: ptr) => ptr>();
const pointer = identity(foreign.addressOf(registeredAddress), addAddress);
const pointerMatches = mem.addr(pointer) === addAddress ? 1 : 0;
const signBit = foreign.indirect<(value: i32) => i32>();
const highBit = signBit(foreign.addressOf(registeredSignBit), -2147483648);
const lowBit = signBit(foreign.addressOf(registeredSignBit), 1073741824);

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
  write3(foreign.addressOf(registeredWrite3), left.data, right.data, output.data);
  console.log("ABI_C_REGISTRATION_PASS small=" + small + " large=" + large + " pointer=" + pointerMatches + " bits=" + highBit + "," + lowBit + " write=" + mem.readU16(output.data, 0) + "," + mem.readU16(output.data, 2) + "," + mem.readU16(output.data, 4));
} finally {
  output.close();
  right.close();
  left.close();
}
