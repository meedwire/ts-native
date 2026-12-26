// duplexPair (Node 22.6+): two Duplex sides wired to each other, and the
// default highWaterMark of Node 22 (65536 bytes, 16 objects). Compared with Node.
import { console } from "native:console";
import { duplexPair, getDefaultHighWaterMark, Writable } from "native:stream";
import type { Buffer } from "native:buffer";
const [a, b] = duplexPair();
b.on("data", (chunk: Buffer): void => { console.log("b got " + chunk.toString()); });
b.on("end", (): void => { console.log("b end"); });
a.write("hello", (): void => { console.log("a write done"); });
a.end("bye");
console.log("hwm " + getDefaultHighWaterMark(false) + " " + getDefaultHighWaterMark(true) + " " + new Writable().writableHighWaterMark);
b.on("close", (): void => { console.log("DUPLEX_PAIR_DONE"); });
