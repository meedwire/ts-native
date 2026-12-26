import { console } from "native:console";
import net from "native:net";
import type { AddressInfo, Socket } from "native:net";
import "native:string";

// native:net over real TCP with Node's event order: a server echoes in upper
// case; the client connects, writes, ends; 'data', 'end', 'close' on both
// sides; then the server closes. Checked against Node.

const server = net.createServer((socket: Socket): void => {
  socket.setEncoding("utf8");
  let received = "";
  socket.on("data", (chunk: string): void => {
    received = received + chunk;
    socket.write(chunk.toUpperCase());
  });
  socket.on("end", (): void => {
    console.log("server end [" + received + "]");
    socket.end();
  });
  socket.on("close", (hadError: boolean): void => {
    console.log("server socket close " + hadError);
    server.close();
  });
});
server.on("close", (): void => {
  console.log("server close");
});
server.listen(0, "127.0.0.1", (): void => {
  const port = (server.address() as AddressInfo).port;
  console.log("listening " + server.listening + " " + (port > 0));
  const client = net.connect(port, "127.0.0.1", (): void => {
    console.log("client connect " + (client.remotePort === port) + " " + client.remoteAddress);
    client.write("hello ");
    client.end("world");
  });
  client.setEncoding("utf8");
  let echoed = "";
  client.on("data", (chunk: string): void => {
    echoed = echoed + chunk;
  });
  client.on("end", (): void => {
    console.log("client end [" + echoed + "]");
  });
  client.on("close", (hadError: boolean): void => {
    console.log("client close " + hadError);
  });
});
