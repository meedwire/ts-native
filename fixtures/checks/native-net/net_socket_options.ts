// socket.setNoDelay() / setKeepAlive() and the noDelay / keepAlive / keepAliveInitialDelay options of
// connect() and createServer(), as in Node: both return the socket, a call made before connecting is
// remembered and applied at connect, setNoDelay() without an argument means true, and a delay that is
// not a number throws ERR_INVALID_ARG_TYPE. Node exposes no getter, so this proves chaining, order and the
// absence of errors; the system call itself is proved with strace (KNOWN_ISSUES §261). Compared with Node.
import net from "native:net";
import { console } from "native:console";
import type { Server, Socket } from "native:net";
import "native:string";

function attempt(run: () => unknown): string {
  try {
    run();
    return "ok";
  } catch (error) {
    return error instanceof Error && "code" in error ? String(error.code) + ": " + error.message : "other";
  }
}
function portOf(server: Server): number {
  const address = server.address();
  return typeof address === "object" && address !== null ? address.port : 0;
}

const idle = new net.Socket();
console.log("before connect " + (idle.setNoDelay() === idle) + " " + (idle.setNoDelay(false) === idle) + " " + (idle.setKeepAlive(true, 1500) === idle) + " " + (idle.setKeepAlive() === idle));
idle.destroy();

console.log(attempt((): void => { net.createServer({ keepAliveInitialDelay: -5, keepAlive: true, noDelay: true }); }));
// @ts-expect-error: a string delay on purpose
console.log(attempt((): void => { net.createServer({ keepAliveInitialDelay: "1" }); }));
// @ts-expect-error: a string delay on purpose
console.log(attempt((): void => { net.connect({ port: 1, keepAliveInitialDelay: "1" }); }));

const server = net.createServer({ noDelay: true, keepAlive: true, keepAliveInitialDelay: 2500 }, (socket: Socket): void => {
  console.log("server socket " + (socket.setNoDelay() === socket) + " " + (socket.setKeepAlive(true, 2500) === socket) + " " + (socket.setNoDelay(false) === socket) + " " + (socket.setKeepAlive(false) === socket));
  socket.end("hi");
});
server.listen(0, "127.0.0.1", (): void => {
  const port = portOf(server);
  const first = new net.Socket();
  // Before connecting: remembered, applied once the connection exists.
  first.setNoDelay(true).setKeepAlive(true, 3000);
  first.connect(port, "127.0.0.1", (): void => {
    console.log("first connected " + (first.setNoDelay(true).setKeepAlive(true, 3000).setNoDelay(false).setKeepAlive(true, 4000).remotePort === port));
  });
  first.on("data", (): void => {});
  first.on("close", (): void => {
    const second = net.connect({ port, host: "127.0.0.1", noDelay: true, keepAlive: true, keepAliveInitialDelay: 1000 });
    second.on("connect", (): void => { console.log("second connected " + (second.setKeepAlive(true, 1000) === second)); });
    second.on("data", (): void => {});
    second.on("close", (): void => {
      server.close();
      console.log("NET_SOCKET_OPTIONS_DONE");
    });
  });
});
