// Development tool: compiles an MSL file with the system Metal compiler and
// prints MSL_OK or the compiler's message. Written in TS and built by ntsc, so
// it doubles as a check that Metal is reachable from compiled TS.
//
//   ntsc compile tools/msl-check.ts -o msl-check && ./msl-check shader.metal
import process from "native:process";
import { console } from "native:console";
import "native:string";
import { foreign, type ptr, type usize, type utf8, type i32 } from "native:ffi";
import { framework, library } from "native:link";
import { mem } from "native:mem";

framework("Foundation");
framework("Metal");
library("objc");

const c = foreign.lib("c");
const open = c.fn<(path: utf8, flags: i32) => i32>("open");
const read = c.fn<(fd: i32, buf: ptr, n: usize) => i32>("read");
const close = c.fn<(fd: i32) => i32>("close");
const malloc = c.fn<(size: usize) => ptr>("malloc");
const createDevice = c.fn<() => ptr>("MTLCreateSystemDefaultDevice");
const getClass = c.fn<(name: utf8) => ptr>("objc_getClass");
const sel = c.fn<(name: utf8) => ptr>("sel_registerName");
const send = c.fn<(receiver: ptr, selector: ptr) => ptr>("objc_msgSend");
const sendP = c.fn<(receiver: ptr, selector: ptr, a: ptr) => ptr>("objc_msgSend");
// Returned as an integer: a null `ptr` handle does not compare equal to 0.
const sendPPP = c.fn<(receiver: ptr, selector: ptr, a: ptr, b: ptr, c: ptr) => usize>("objc_msgSend");
const sendText = c.fn<(receiver: ptr, selector: ptr) => utf8>("objc_msgSend");

const CAPACITY = 1048576;
const path = process.argv[2];
const fd = open(path, 0);
if (fd < 0) {
  console.log("MSL_ERROR cannot open " + path);
  process.exitCode = 2;
} else {
  const buf = malloc(CAPACITY);
  const n = read(fd, buf, CAPACITY - 1);
  close(fd);
  mem.writeU8(buf, n, 0);
  const device = createDevice();
  const source = sendP(getClass("NSString"), sel("stringWithUTF8String:"), buf);
  const errorSlot = malloc(8);
  mem.writeUsize(errorSlot, 0, 0);
  const lib = sendPPP(device, sel("newLibraryWithSource:options:error:"), source, 0, errorSlot);
  const error = mem.readUsize(errorSlot, 0);
  if (lib === 0) {
    if (error !== 0) {
      console.log("MSL_ERROR " + sendText(send(error as ptr, sel("localizedDescription")), sel("UTF8String")));
    } else {
      console.log("MSL_ERROR unknown");
    }
    process.exitCode = 1;
  } else {
    console.log("MSL_OK");
    if (error !== 0) {
      console.log("MSL_WARN " + sendText(send(error as ptr, sel("localizedDescription")), sel("UTF8String")));
    }
  }
}
