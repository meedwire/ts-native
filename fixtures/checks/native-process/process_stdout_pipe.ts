// readable.pipe(process.stdout): the chunks (strings and bytes) reach stdout,
// the pipe does not end stdout (writing after the source ended still prints),
// and the 'pipe'/'unpipe' events reach stdout's listeners. Checked against Node.
import { console } from "native:console";
import process from "native:process";
import { Readable } from "native:stream";
import { Buffer } from "native:buffer";
import { setImmediate } from "native:timers";
import "native:string";

process.stdout.on("pipe", (): void => { console.log("[pipe event]"); });
const source = new Readable({ read(): void {} });
source.pipe(process.stdout);
source.push("first line\n");
source.push(Buffer.from("second line\n"));
source.push(null);
source.on("end", (): void => {
  setImmediate((): void => {
    process.stdout.write("after end, stdout is still open\n");
    console.log(process.stdout.writable, typeof process.stdout.on);
  });
});
