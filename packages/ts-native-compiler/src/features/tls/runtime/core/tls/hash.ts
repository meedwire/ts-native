/** The SHA-2 family by name: SHA-256 is this core's own, the longer two are native:crypto's. */
import { mem } from "native:mem";
import { __ntsc_string_data_address_native } from "native:ts";
import { Bytes } from "../bytes";
import { __ntsc_crypto_Digest } from "../../../../crypto/runtime/digests";
import { sha256 } from "./crypto";

export type HashName = "sha256" | "sha384" | "sha512";

export function hashOf(name: HashName, message: Bytes): Bytes {
  if (name === "sha256") return sha256(message);
  const hash = new __ntsc_crypto_Digest(name);
  hash.update(message.data, message.length);
  const out = new Bytes(hash.size), made = hash.digest();
  mem.copy(out.data, __ntsc_string_data_address_native(made), hash.size);
  out.length = hash.size;
  return out;
}
