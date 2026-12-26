import { console } from "native:console";
import { foreign, type ptr, type usize } from "native:ffi";
import { mem } from "native:mem";
import { u32, type U32 } from "native:u32";

const libc = foreign.lib("c");
const allocate = libc.fn<(size: usize) => ptr>("malloc");
const release = libc.fn<(address: ptr) => void>("free");

function storeWord(address: ptr, value: U32): void {
  u32.store(address, 0, value);
}

function loadWord(address: ptr): U32 {
  return u32.load(address, 0);
}

const owner: ptr = allocate(8);
if (owner === 0) throw new Error("TYPED_PTR_ALLOCATION");
try {
  mem.fill(owner, 0, 8);
  storeWord(owner, u32.from(6));
  if (u32.to(loadWord(owner)) !== 6) throw new Error("TYPED_PTR_FOREIGN_HANDLE");

  const address: ptr = mem.addr(owner);
  storeWord(address, u32.from(0x12345678));
  if (u32.to(loadWord(address)) !== 0x12345678) throw new Error("TYPED_PTR_TAGGED_ADDRESS");
  if (u32.to(loadWord(owner)) !== 0x12345678) throw new Error("TYPED_PTR_SHARED_MEMORY");
  console.log("TYPED_PTR_DUAL_PASS");
} finally {
  release(owner);
}
