import { abi, foreign, type i32, type usize } from "native:ffi";

const trimGc = foreign.lib("c").fn<() => usize>("ntsc_gc_trim");
const trimCollect = foreign.lib("c").fn<() => usize>("ntsc_gc_collect");

const trimKept: string[] = [];
let trimResult = 0;

function trimChurn(): void {
  // Nothing holds one to the other, so what is left on the stack keeps only the last.
  for (let i = 0; i < 40000; i++) {
    const name = "row " + i;
    if (name === "row " + Math.floor(i / 4000) * 4000) trimKept.push("kept " + i);
  }
}
function trimSound(rounds: number): boolean {
  if (trimKept.length !== rounds * 10) return false;
  for (let i = 0; i < trimKept.length; i++) if (trimKept[i] !== "kept " + (i % 10) * 4000) return false;
  return true;
}

trimChurn();
trimCollect();
if (trimGc() > 1024 * 1024) trimResult += 1;
if (trimGc() === 0) trimResult += 2;
if (trimSound(1)) trimResult += 4;
// The allocator goes on from an empty list.
trimChurn();
trimCollect();
trimGc();
if (trimSound(2)) trimResult += 8;

@abi("value", "raw-return")
function ntsc_gc_shared_trim_probe_result(): i32 {
  return trimResult;
}
