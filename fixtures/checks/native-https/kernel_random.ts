import { console } from "native:console";
import { Bytes, MAX_BYTES } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import { fillRandom, randomBytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/random";

function rejectsLength(length: number): boolean {
  try { randomBytes(length).close(); return false; }
  catch (error) { return error instanceof Error && error.message === "TLS_RANDOM_LENGTH"; }
}

function checkSize(storage: Bytes, expected: number): void {
  if (storage.length !== expected) throw new Error("RANDOM_SIZE");
}

if (!rejectsLength(-1) || !rejectsLength(0.5) || !rejectsLength(MAX_BYTES + 1)) throw new Error("RANDOM_LENGTH_GUARD");
const empty = randomBytes(0);
const first = randomBytes(513);
const second = randomBytes(513);
const reused = new Bytes(1);
try {
  checkSize(empty, 0); checkSize(first, 513); checkSize(second, 513);
  let different = false;
  for (let i = 0; i < first.length; i++) if (first.at(i) !== second.at(i)) different = true;
  if (!different) throw new Error("RANDOM_REPEATED_SAMPLE");
  fillRandom(reused, 257);
  checkSize(reused, 257);
  fillRandom(reused, 0);
  checkSize(reused, 0);
} finally {
  empty.close(); first.close(); second.close(); reused.close();
}
console.log("KERNEL_RANDOM_PASS");
