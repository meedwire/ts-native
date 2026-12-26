// socket.connect() again in 'close' reuses the Socket, as in Node (destroyImpl.
// undestroy: fresh readable/writable states); it used to stay destroyed and
// hang. Compared with Node.
import net from "native:net";
import { console } from "native:console";
import type { AddressInfo, Socket } from "native:net";
import "native:string";
let connections = 0;
let connects = 0;
const server = net.createServer((s: Socket) => { connections++; s.resume(); });
server.listen(0, () => {
  const port = (server.address() as AddressInfo).port;
  const socket = net.createConnection(port);
  socket.on("connect", () => { connects++; socket.end("x"); });
  socket.on("close", () => {
    console.log("close #" + connects);
    if (connects < 2) socket.connect(port);
    else { server.close(); console.log("connections " + connections); }
  });
});
