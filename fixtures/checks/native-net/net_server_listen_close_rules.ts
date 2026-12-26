// net.Server rules as in Node: listen() twice throws ERR_SERVER_ALREADY_LISTEN;
// close() right after listen() means no 'listening'; a non-function close
// callback is ignored; maxConnections starts undefined and 0 drops every
// connection ('drop' carries both ends); pauseOnConnect leaves the socket
// unread until resume(); bytesWritten counts writes queued before 'connect'.
// Compared with Node.
import net from "native:net";
import { console } from "native:console";
import type { AddressInfo, Socket } from "native:net";
import { Buffer } from "native:buffer";
import "native:string";

const quiet = net.createServer();
quiet.on("listening", (): void => { console.log("unexpected listening"); });
quiet.listen(0);
quiet.close();
const once = net.createServer();
once.listen(0, (): void => {
  try {
    once.listen(0);
  } catch (error) {
    console.log("second listen " + (error instanceof Error && "code" in error ? String(error.code) : "?"));
  }
  // @ts-expect-error: a string on purpose (Node ignores a non-function callback)
  once.close("not a function");
  console.log("maxConnections default " + String(net.createServer().maxConnections));
  dropAll();
});

function dropAll(): void {
  const server = net.createServer((): void => { console.log("unexpected connection"); });
  server.maxConnections = 0;
  // Read by name (Record): a structural type with optional fields over the runtime's object is KNOWN_ISSUES §110.
  server.on("drop", (data?: Record<string, unknown>): void => {
    const fields = data ?? {};
    const local = fields["localPort"];
    const remote = fields["remotePort"];
    console.log("drop " + (typeof local === "number" && local > 0) + " " + (typeof remote === "number" && remote > 0) + " " + String(fields["remoteFamily"]));
    server.close();
    paused();
  });
  server.listen(0, "127.0.0.1", (): void => {
    net.connect({ host: "127.0.0.1", port: (server.address() as AddressInfo).port }).on("error", (): void => {});
  });
}

function paused(): void {
  const server = net.createServer({ pauseOnConnect: true }, (socket: Socket): void => {
    socket.on("data", (data: Buffer): void => {
      console.log("paused socket data " + data.toString());
      socket.end();
      server.close();
    });
    setImmediateLike((): void => {
      console.log("bytesRead before resume " + socket.bytesRead);
      socket.resume();
    });
  });
  server.listen(0, "127.0.0.1", (): void => {
    const client = net.connect({ host: "127.0.0.1", port: (server.address() as AddressInfo).port });
    client.cork();
    client.write("one");
    client.write(Buffer.from("twø", "utf8"));
    client.uncork();
    console.log("bytesWritten while connecting " + client.bytesWritten);
    client.on("end", (): void => { client.end(); });
  });
}

function setImmediateLike(run: () => void): void {
  const timer = net.createServer();
  timer.listen(0, "127.0.0.1", (): void => {
    timer.close((): void => { run(); });
  });
}
