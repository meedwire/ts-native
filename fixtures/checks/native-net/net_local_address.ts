// net.connect with localAddress/localPort binds the socket first (Node's
// internalConnect): the connection comes from that address, and an address
// the host does not have fails with a 'bind' system error. Compared with Node.
import { console } from "native:console";
import net from "native:net";
import type { AddressInfo, ErrnoException, Socket } from "native:net";

let seen = "";
const server = net.createServer((socket: Socket): void => {
  seen = String(socket.remoteAddress);
  socket.end();
});
server.listen(0, "127.0.0.1", (): void => {
  const port = (server.address() as AddressInfo).port;
  let from = "";
  const bound: Socket = net.connect({ host: "127.0.0.1", port: port, localAddress: "127.0.0.1" }, (): void => {
    from = String(bound.localAddress);
  });
  bound.on("close", (): void => {
    console.log("bound from " + from + ", server saw " + seen);
    const failing = net.connect({ host: "127.0.0.1", port: port, localAddress: "1.2.3.4" });
    failing.on("error", (error: ErrnoException): void => {
      console.log("bind error " + error.code + " syscall=" + error.syscall + " address=" + String(error.address));
      server.close();
      console.log("LOCAL_ADDRESS_DONE");
    });
  });
  bound.resume();
});
