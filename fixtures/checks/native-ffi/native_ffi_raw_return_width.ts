import { console } from "native:console";
import { foreign, type i32, type isize, type usize } from "native:ffi";
import { below, same, whole } from "./native_ffi_raw_return_width_raw.ts";

const narrow = foreign.indirect<(v: usize) => i32>(), wide = foreign.indirect<(v: usize) => isize>();
// 0xfeffffff swapped is 0xfffffffe, which is -2.
console.log("negative", narrow(foreign.addressOf(below), 0xfeffffff), narrow(foreign.addressOf(same), 0xfeffffff), wide(foreign.addressOf(whole), 0xfeffffff));
console.log("positive", narrow(foreign.addressOf(below), 0x01000000), narrow(foreign.addressOf(same), 0x01000000), wide(foreign.addressOf(whole), 0x01000000));
