import { console } from "native:console";
import net from "native:net";
import type { AddressInfo, Server, Socket } from "native:net";

// socket.server is the accepting server and stays set after the socket closes, so a 'close' listener can still close it.
const server: Server = net.createServer(onSocket);
function onSocket(socket: Socket) {
  console.log("accepted " + (socket.server === server));
  socket.on("close", () => {
    console.log("close " + (socket.server === server));
    socket.server!.close();
  });
  socket.end();
}
server.on("close", () => console.log("server closed"));
server.listen(0, () => {
  const client = net.createConnection((server.address() as AddressInfo).port);
  client.resume();
});
