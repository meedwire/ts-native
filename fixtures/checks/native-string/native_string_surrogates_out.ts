// Half of a surrogate pair written to a file and to a socket: each half leaves as U+FFFD, and the two together as the character.
import { console } from "native:console";
import { readFileSync, writeFileSync, unlinkSync } from "native:fs";
import { createServer, connect } from "native:net";
import process from "native:process";
import "native:string";
const high = "🙂".charAt(0), low = "🙂".charAt(1);
const path = "/tmp/ntsc-halves-" + process.pid + ".txt";
writeFileSync(path, "a" + high + "b" + low + high + low);
console.log("file", readFileSync(path).toString("hex"), readFileSync(path, "utf8").length);
unlinkSync(path);
const server = createServer((socket) => {
  let got = "";
  socket.on("data", (chunk) => { got = got + chunk.toString("hex"); });
  socket.on("end", () => { console.log("socket", got); socket.end(); server.close(); });
});
server.listen(0, "127.0.0.1", () => {
  const address = server.address();
  if (address === null || typeof address === "string") return;
  const client = connect(address.port, "127.0.0.1", () => { client.write("a" + high); client.end("b" + low + high + low); });
});
