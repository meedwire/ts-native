// Corked writes leave in one write (net.Socket._writev, Node's writevGeneric),
// so the peer reads them in one 'data'. Without _writev every chunk was its own
// send(): 300 segments, and the reader woke up in the middle of them (an HTTP
// response read cut after its chunk size). Compared with Node.
import net from "native:net";
import process from "native:process";
import { console } from "native:console";
import type { AddressInfo, Socket } from "native:net";
import "native:string";

const server = net.createServer((socket: Socket) => {
  socket.cork();
  let index = 0;
  while (index < 300) {
    socket.write("chunk " + (index < 100 ? "0" : "") + (index < 10 ? "0" : "") + index + ";");
    index += 1;
  }
  process.nextTick(() => {
    socket.uncork();
    socket.end();
  });
});

server.listen(0, () => {
  const client = net.connect((server.address() as AddressInfo).port);
  let reads = 0;
  let bytes = 0;
  let text = "";
  client.on("data", (chunk) => {
    reads += 1;
    bytes += chunk.length;
    text += chunk.toString();
  });
  client.on("end", () => {
    console.log("reads " + reads + ", bytes " + bytes);
    console.log("first " + text.slice(0, 20) + " last " + text.slice(text.length - 10));
    server.close();
  });
});
