import { console } from "native:console";
import { u32 } from "native:u32";
import { zeroBytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto";

const arena = zeroBytes(32, "erase");
try {
  const address = arena.data;
  u32.store(address, 0, u32.from(6));
  u32.store(address, 4, u32.from(0));
  if (u32.to(u32.load(address, 0)) !== 6) throw new Error("AES_SBOX_PTR_KIND_COLLISION");
  console.log("AES_SBOX_PTR_CASE_PASS");
} finally { arena.close(); }
