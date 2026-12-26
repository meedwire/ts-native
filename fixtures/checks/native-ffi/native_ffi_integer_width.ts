import { foreign, type ptr, type usize, type isize, type u8, type i8, type u16, type i16, type u32, type i32, type i64, type u64, type utf8 } from "native:ffi";
import { console } from "native:console";

const widthLibc = foreign.lib("c");
const widthParseUnsigned = widthLibc.fn<(text: utf8, end: ptr, base: i32) => usize>("strtoul");
const widthParseU32 = widthLibc.fn<(text: utf8, end: ptr, base: i32) => u32>("strtoul");
const widthParseSigned = widthLibc.fn<(text: utf8, end: ptr, base: i32) => isize>("strtol");
const widthAbsolute = widthLibc.fn<(value: isize) => isize>("labs");
const widthIdentityUnsigned = widthLibc.fn<(value: usize) => usize>("labs");
const widthByteOrder = widthLibc.fn<(value: u32) => u32>("htonl");
const widthParseU8 = widthLibc.fn<(text: utf8, end: ptr, base: i32) => u8>("strtoul");
const widthParseI8 = widthLibc.fn<(text: utf8, end: ptr, base: i32) => i8>("strtol");
const widthParseU16 = widthLibc.fn<(text: utf8, end: ptr, base: i32) => u16>("strtoul");
const widthParseI16 = widthLibc.fn<(text: utf8, end: ptr, base: i32) => i16>("strtol");
const widthAbsoluteI8 = widthLibc.fn<(value: i8) => i32>("abs");
const widthAbsoluteI16 = widthLibc.fn<(value: i16) => i32>("abs");
const widthLongLongAbsolute = widthLibc.fn<(value: i64 | number) => isize>("llabs");
const widthUnsignedLongLong = widthLibc.fn<(value: u64 | number) => usize>("llabs");
const widthParseLongLong = widthLibc.fn<(text: utf8, end: ptr, base: i32) => i64>("strtoll");
const widthExactLongLongLow = widthLibc.fn<(value: i64) => u32>("llabs");
const widthOpaqueAbsolute = widthLibc.fn<(value: i64) => i64>("llabs");
const widthOpaqueUnsigned = widthLibc.fn<(text: utf8, end: ptr, base: i32) => u64>("strtoull");
const widthUnsignedFirstBit = widthLibc.fn<(value: u64) => i32>("ffsll");

const parsedU32 = widthParseU32("4294967295", 0, 10);
if (parsedU32 !== 4294967295) {
  console.log("U32_RETURN_MISMATCH");
  console.log(parsedU32);
  throw new Error("u32 return sign extension");
}
if (widthByteOrder(2147483648) !== 128 || widthByteOrder(-1) !== 4294967295) throw new Error("u32 argument/return conversion");
if (widthParseU8("255", 0, 10) !== 255 || widthParseI8("255", 0, 10) !== -1) throw new Error("byte return extension");
if (widthParseU16("65535", 0, 10) !== 65535 || widthParseI16("65535", 0, 10) !== -1) throw new Error("short return extension");
if (widthAbsoluteI8(255) !== 1 || widthAbsoluteI16(65535) !== 1) throw new Error("narrow signed argument extension");
if (widthParseUnsigned("4294967297", 0, 10) !== 4294967297) throw new Error("usize return truncation");
if (widthParseSigned("-4294967297", 0, 10) !== -4294967297) throw new Error("isize return truncation");
if (widthAbsolute(-4294967297) !== 4294967297) throw new Error("isize argument truncation");
if (widthIdentityUnsigned(4294967297) !== 4294967297) throw new Error("usize argument truncation");
if (widthAbsolute(-9007199254740991) !== 9007199254740991) throw new Error("safe integer boundary truncation");
if (widthIdentityUnsigned(9007199254740991) !== 9007199254740991) throw new Error("unsigned safe integer boundary truncation");
if (widthAbsolute(-4294967297.75) !== 4294967297) throw new Error("boxed fractional argument conversion");
if (widthLongLongAbsolute(-4294967297.75) !== 4294967297) throw new Error("i64 number conversion");
if (widthUnsignedLongLong(4294967297.75) !== 4294967297) throw new Error("u64 number conversion");
if (widthExactLongLongLow(widthParseLongLong("9223372036854775807", 0, 10)) !== 4294967295) throw new Error("opaque i64 lost exact bits");
if (widthExactLongLongLow(widthOpaqueAbsolute(widthParseLongLong("-9223372036854775807", 0, 10))) !== 4294967295) throw new Error("opaque signed forwarding lost bits");
if (widthUnsignedFirstBit(widthOpaqueUnsigned("9223372036854775808", 0, 10)) !== 64) throw new Error("opaque unsigned high bit lost");
console.log("NATIVE_FFI_INTEGER_WIDTH_PASS");
