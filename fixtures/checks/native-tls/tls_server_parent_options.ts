// net.Server and tls.Server keep allowHalfOpen and pauseOnConnect as public
// fields (Node's net.Server.call(this, options) for tls). With pauseOnConnect a
// TLS server socket still completes its handshake, starts paused, and gets the
// client's data only once resumed; with allowHalfOpen it stays writable after
// the client's 'end'. Compared with Node.
import tls from "native:tls";
import type { TLSSocket } from "native:tls";
import net from "native:net";
import type { AddressInfo } from "native:net";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import { setTimeout } from "native:timers";
import "native:string";
import { agent1Cert, agent1Key } from "./tls_keys.ts";

const plain = net.createServer();
console.log("net default: allowHalfOpen=" + plain.allowHalfOpen + " pauseOnConnect=" + plain.pauseOnConnect);
const plainSet = net.createServer({ allowHalfOpen: true, pauseOnConnect: true });
console.log("net set: allowHalfOpen=" + plainSet.allowHalfOpen + " pauseOnConnect=" + plainSet.pauseOnConnect);
const secureDefault = tls.createServer({ key: agent1Key, cert: agent1Cert });
console.log("tls default: allowHalfOpen=" + secureDefault.allowHalfOpen + " pauseOnConnect=" + secureDefault.pauseOnConnect);

const lines: string[] = [];
const server = tls.createServer({ key: agent1Key, cert: agent1Cert, allowHalfOpen: true, pauseOnConnect: true }, (socket: TLSSocket): void => {
  lines.push("secureConnection allowHalfOpen=" + socket.allowHalfOpen + " paused=" + socket.isPaused());
  let received = "";
  socket.on("data", (chunk: Buffer): void => { received += chunk.toString(); });
  socket.on("end", (): void => {
    lines.push("server end received=" + received + " writable=" + socket.writable);
    socket.end("bye");
  });
  setTimeout((): void => {
    lines.push("resume, received so far=" + received.length);
    socket.resume();
  }, 100);
});
console.log("tls set: allowHalfOpen=" + server.allowHalfOpen + " pauseOnConnect=" + server.pauseOnConnect);

server.listen(0, "127.0.0.1", (): void => {
  const client = tls.connect({ port: (server.address() as AddressInfo).port, host: "127.0.0.1", rejectUnauthorized: false }, (): void => {
    client.end("hello");
  });
  let reply = "";
  client.on("data", (chunk: Buffer): void => { reply += chunk.toString(); });
  client.on("close", (): void => {
    lines.push("client close reply=" + reply);
    server.close();
    let index = 0;
    while (index < lines.length) {
      console.log(lines[index]!);
      index += 1;
    }
  });
});
