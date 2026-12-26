// Duplex lifecycle with Node's semantics: write goes through _write, destroy
// marks the stream at once and emits 'close' on the next tick.
import { console } from "native:console";
import { Duplex } from "native:stream";
import type { StreamCallback } from "native:stream";
import type { BufferEncoding } from "native:buffer";
import { Buffer } from "native:buffer";
import process from "native:process";

const written: string[] = [];
const stream = new Duplex({
  read(): void {},
  write(chunk: Buffer, _encoding: BufferEncoding, callback: StreamCallback): void {
    written.push(chunk.toString());
    callback();
  },
});
let closed = 0;
stream.on("close", (): void => {
  closed = closed + 1;
  console.log("close " + closed + " written=" + written.join(","));
  console.log("STREAM_DONE");
});
console.log("write " + stream.write("ok"));
stream.destroy();
console.log("destroyed " + stream.destroyed + " closed " + closed);
process.nextTick((): void => {
  console.log("tick closed " + closed);
});
