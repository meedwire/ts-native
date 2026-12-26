import { foreign, type ptr, type usize, type isize, type i32 } from "native:ffi";
import { mem } from "native:mem";
import { console } from "native:console";

// Darwin LP64: ioctl's request is unsigned long and its pointer is variadic.
const ioctlLibc = foreign.lib("c");
const ioctlAllocate = ioctlLibc.fn<(size: usize) => ptr>("malloc");
const ioctlFree = ioctlLibc.fn<(data: ptr) => void>("free");
const ioctlSocketPair = ioctlLibc.fn<(domain: i32, type: i32, protocol: i32, pair: ptr) => i32>("socketpair");
const ioctlNonBlocking = ioctlLibc.fn<(fd: i32, request: usize, flag: ptr) => i32>("ioctl", { variadicFixedArity: 2 });
const ioctlFlags = ioctlLibc.fn<(fd: i32, command: i32) => i32>("fcntl");
const ioctlReceive = ioctlLibc.fn<(fd: i32, data: ptr, size: usize, flags: i32) => isize>("recv");
const ioctlErrno = ioctlLibc.fn<() => ptr>("___error");
const ioctlClose = ioctlLibc.fn<(fd: i32) => i32>("close");

const pair = ioctlAllocate(16);
const flag = ioctlAllocate(8);
mem.writeI32(flag, 0, 1);
if (ioctlSocketPair(1, 1, 0, pair) !== 0) throw new Error("socketpair failed");
const reader = mem.readI32(pair, 0);
const writer = mem.readI32(pair, 4);
try {
  const result = ioctlNonBlocking(reader, 0x8004667e, flag);
  if (result !== 0) {
    console.log("FIONBIO_REQUEST_MISMATCH");
    console.log(result);
    console.log(mem.readI32(ioctlErrno(), 0));
    throw new Error("FIONBIO unsigned request mismatch");
  }
  if ((ioctlFlags(reader, 3) & 4) !== 4) throw new Error("FIONBIO did not set O_NONBLOCK");
  if (ioctlReceive(reader, flag, 1, 0) !== -1 || mem.readI32(ioctlErrno(), 0) !== 35) throw new Error("nonblocking socket did not return EAGAIN");
  console.log("NATIVE_FFI_IOCTL_SOCKET_PASS");
} finally {
  ioctlClose(reader);
  ioctlClose(writer);
  ioctlFree(flag);
  ioctlFree(pair);
}
