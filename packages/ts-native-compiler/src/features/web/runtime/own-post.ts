/** What the program's own client (own-http.ts, own-wire.ts) leaves in a box: it runs in the program's thread, so it cannot wait there for room. */
import { abi } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import { webBoxPost, WEB_BOX_PAUSED } from "./mailbox.ts";

"use raw";

/** Returns 1 when the box is above its limit: the caller stops reading, and the box says when to go on. */
function ntsc_web_own_post(box: ptr, kind: u32, aux: i32, bytes: ptr, length: usize): u32 {
  const full = webBoxPost(box, kind, aux, bytes, length);
  if (full !== 0) mem.writeU32(box, WEB_BOX_PAUSED, 1);
  return full;
}
abi.c(ntsc_web_own_post);
