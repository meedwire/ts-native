// A socket's stream sizes come from its options (readableHighWaterMark,
// writableHighWaterMark, highWaterMark), as in Node; without them, the
// stream default. Compared with Node.
import { console } from "native:console";
import net from "native:net";
import type { AddressInfo, Socket } from "native:net";

const plain = new net.Socket();
const sized = new net.Socket({ readableHighWaterMark: 1024, writableHighWaterMark: 2048 });
const both = new net.Socket({ highWaterMark: 512 });
console.log(plain.readableHighWaterMark + " " + plain.writableHighWaterMark);
console.log(sized.readableHighWaterMark + " " + sized.writableHighWaterMark);
console.log(both.readableHighWaterMark + " " + both.writableHighWaterMark);
const server = net.createServer((socket: Socket): void => {
  socket.end();
});
server.listen(0, "127.0.0.1", (): void => {
  const address = server.address() as AddressInfo;
  const client = net.connect({ port: address.port, host: "127.0.0.1", readableHighWaterMark: 100 });
  console.log("connect " + client.readableHighWaterMark);
  client.on("close", (): void => {
    server.close();
    console.log("SOCKET_OPTIONS_DONE");
  });
  client.resume();
});
