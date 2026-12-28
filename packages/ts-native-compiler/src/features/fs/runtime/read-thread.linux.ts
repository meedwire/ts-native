/** Linux: read-posix.ts, and where the errno of a thread is. */
import { abi, foreign } from "native:ffi";
import type { i32, ptr } from "native:ffi";
import { mem } from "native:mem";
import "./read-posix.ts";

"use raw";

const fsReadErrnoAddress = foreign.lib("c").fn<() => ptr>("__errno_location");

function ntsc_fs_read_errno(): i32 {
  return mem.readI32(fsReadErrnoAddress(), 0);
}
abi.c(ntsc_fs_read_errno);
