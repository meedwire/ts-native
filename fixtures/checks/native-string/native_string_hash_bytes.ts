import { console } from "native:console";
import { Map } from "native:map";
import { Set } from "native:set";
import { __ntsc_string_hash_bytes_native } from "native:ts";

function verifyHash(key: string, expected: number): void {
  if (__ntsc_string_hash_bytes_native(key) !== expected) throw new Error("unexpected byte hash");
}

verifyHash("", 5381);
verifyHash("a", 177670);
verifyHash("a\0b", 193482728);
verifyHash("ação", 944437829);
verifyHash("👋", 1021534736);
let longKey = "";
for (let i = 0; i < 8; i++) longKey += "0123456789";
verifyHash(longKey, 668243565);

// Distinct strings with the same hash, through a table resize and deletion.
verifyHash("az", 5863232);
verifyHash("bY", 5863232);
const index = new Map<string, number>();
const seen = new Set<string>();
const keys = ["az", "bY", "ação", "👋", "a\0b", "a", "", longKey, "x", "y", "z"];
for (let i = 0; i < keys.length; i++) {
  const key = keys[i];
  if (key === undefined) throw new Error("missing key");
  index.set(key, i);
  seen.add(key);
}
index.delete("az");
seen.delete("az");
if (index.has("az") || seen.has("az")) throw new Error("deleted key");
for (let i = 1; i < keys.length; i++) {
  const key = keys[i];
  if (key === undefined || index.get(key) !== i || !seen.has(key)) throw new Error("lookup");
}
console.log("HASH_BYTES_OK");
