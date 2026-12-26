import { console } from "native:console";
import { foreign, type ptr, type usize } from "native:ffi";
import { mem } from "native:mem";
import { u32 } from "native:u32";

const libc = foreign.lib("c");
const malloc = libc.fn<(length: usize) => ptr>("malloc");
const free = libc.fn<(address: ptr) => void>("free");
let order = 0;
let evaluations = 0;
const scratch = malloc(16);

function offset(stage: number): number {
  order = order * 10 + stage;
  evaluations = evaluations + 1;
  return 4;
}

function byte(): number {
  order = order * 10 + 5;
  evaluations = evaluations + 1;
  return 0xA5;
}

function count(stage: number): number {
  order = order * 10 + stage;
  evaluations = evaluations + 1;
  // Nested intrinsics must not overwrite operands of the outer intrinsic.
  mem.fill(scratch, 0x7E, 16);
  mem.copy(mem.addr(scratch) + 8, scratch, 4);
  return 4;
}

function checkEvaluations(expectedOrder: number, expectedCount: number): void {
  if (order !== expectedOrder || evaluations !== expectedCount) throw new Error("operand evaluation order");
}

function nestedFloatStores(destination: ptr, input: ptr, offsets: ptr): void {
  mem.writeF64(destination, mem.readU8(offsets, 0),
    mem.readF64(input, u32.to(u32.and(u32.load8(offsets, 0), u32.from(0)))) + 0.5);
  mem.writeF32(destination, 8,
    mem.readF32(input, 8 + u32.to(u32.and(u32.load8(offsets, 0), u32.from(0)))) + 0.25);
}

class Block {
  data: ptr = malloc(16);

  copyFrom(source: Block): void {
    mem.copy(mem.addr(this.data) + offset(1), mem.addr(source.data) + offset(2), count(3));
  }

  fill(): void {
    mem.fill(mem.addr(this.data) + offset(4), byte(), count(6));
  }
}

const source = new Block();
const target = new Block();
mem.fill(source.data, 0x31, 16);
mem.fill(target.data, 0x22, 16);
target.copyFrom(source);
checkEvaluations(123, 3);
if (mem.readU8(target.data, 3) !== 0x22 || mem.readU8(target.data, 4) !== 0x31 || mem.readU8(target.data, 7) !== 0x31 || mem.readU8(target.data, 8) !== 0x22) throw new Error("copy bytes");
target.fill();
checkEvaluations(123456, 6);
if (mem.readU8(target.data, 3) !== 0x22 || mem.readU8(target.data, 4) !== 0xA5 || mem.readU8(target.data, 7) !== 0xA5 || mem.readU8(target.data, 8) !== 0x22) throw new Error("fill bytes");
if (mem.readU8(scratch, 8) !== 0x7E || mem.readU8(scratch, 11) !== 0x7E) throw new Error("nested bytes");
mem.writeF64(source.data, 0, 1.25);
mem.writeF32(source.data, 8, 2.5);
mem.fill(scratch, 0, 16);
nestedFloatStores(target.data, source.data, scratch);
if (mem.readF64(target.data, 0) !== 1.75 || mem.readF32(target.data, 8) !== 2.75) {
  throw new Error("nested float stores");
}
free(source.data);
free(target.data);
free(scratch);
console.log("MEM_NESTED_OPERANDS_PASS");
