// fs.readSync copies what it reads into the view's own bytes: a subarray with a
// byteOffset, an offset inside it, a read at a file position, and a 1 MiB read
// (it was a byte-by-byte copy, the whole cost of a big read). Checked against Node.
import fs from "native:fs";
import os from "native:os";
import path from "native:path";
import { console } from "native:console";
import "native:string";
import process from "native:process";

const file = path.join(os.tmpdir(), "ntsc-read-sync-views-" + process.pid + ".bin");
const big = new Uint8Array(1048576 + 7);
for (let i = 0; i < big.length; i++) big[i] = (i * 31 + 7) % 251;
fs.writeFileSync(file, big);

const fd = fs.openSync(file, "r");
const backing = new Uint8Array(16);
const view = backing.subarray(4, 12);
const read = fs.readSync(fd, view, 2, 5, 100);
const shown: number[] = [];
for (let i = 0; i < backing.length; i++) shown.push(backing[i]);
console.log("view read " + read + ": " + shown.join(","));

const whole = new Uint8Array(big.length);
const count = fs.readSync(fd, whole, 0, whole.length, 0);
let sum = 0;
let same = true;
for (let i = 0; i < whole.length; i++) {
  sum = (sum + whole[i] * (i % 13 + 1)) % 1000000007;
  if (whole[i] !== big[i]) same = false;
}
console.log("whole read " + count + " same " + same + " sum " + sum);
fs.closeSync(fd);
fs.unlinkSync(file);
