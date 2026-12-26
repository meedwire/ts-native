import { abi, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
"use raw";

export function registeredAdd(left: i32, right: i32): i32 {
  return left + right;
}

export function registeredAddress(address: ptr): ptr {
  return address;
}

export function registeredSignBit(value: i32): i32 {
  return (value >> 31) & 1;
}

export function registeredWrite3(left: ptr, right: ptr, output: ptr): void {
  for (let index = 0; index < 3; index++) {
    const offset = index * 2;
    mem.writeU16(output, offset, mem.readU16(left, offset) + mem.readU16(right, offset));
  }
  for (let index = 3; index > 0; index--) {
    const offset = (index - 1) * 2;
    mem.writeU16(output, offset, mem.readU16(output, offset) + 1);
  }
}

abi.c(registeredAdd);
abi.c(registeredAddress);
abi.c(registeredSignBit);
abi.c(registeredWrite3);
