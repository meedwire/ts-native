// socket.resetAndDestroy() as in Node: without a connection it destroys with
// ERR_SOCKET_CLOSED; connected, it closes with a RST and the peer reads
// ECONNRESET ("read ECONNRESET"). end() on a socket that never connected
// finishes at once (prefinish, the end callback, finish). Compared with Node.
import net from "native:net";
import { console } from "native:console";
import type { AddressInfo, Socket } from "native:net";
import "native:string";

const lone = new net.Socket();
lone.on("error", (error: Error): void => {
  console.log("lone " + ("code" in error ? String(error.code) : "?") + " " + error.message);
  const unconnected = new net.Socket();
  unconnected.on("prefinish", (): void => { console.log("unconnected prefinish " + unconnected.writable); });
  unconnected.end((): void => {
    console.log("unconnected end callback " + unconnected.writable);
    connected();
  });
});
lone.resetAndDestroy();

function connected(): void {
  const server = net.createServer((socket: Socket): void => {
    socket.on("error", (error: Error): void => {
      console.log("server " + ("code" in error ? String(error.code) : "?") + " " + error.message);
      server.close();
    });
  });
  server.listen(0, "127.0.0.1", (): void => {
    const client = net.connect({ host: "127.0.0.1", port: (server.address() as AddressInfo).port }, (): void => {
      const same = client.resetAndDestroy() === client;
      console.log("client reset returns itself " + same);
    });
    client.on("close", (): void => { console.log("client close"); });
  });
}
