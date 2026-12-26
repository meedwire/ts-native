import { console } from "native:console";
import { performance } from "native:performance";

const ITERATIONS = 120_000_000;
const start = performance.now();
let state = 0x12345678;
let checksum = 0;

for (let i = 0; i < ITERATIONS; i++) {
  state = (state * 1664525 + 1013904223) | 0;
  checksum = (checksum + (state & 1023)) | 0;
  if ((i & 8191) === 0) {
    checksum = (checksum ^ (state >>> 3)) | 0;
  }
}

const end = performance.now();
console.log("CHECKSUM", checksum);
console.log(`Execution time: ${end - start} milliseconds`);
