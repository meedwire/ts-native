// A server TLS socket whose handler does not end it: when the client ends,
// the server socket (allowHalfOpen false, as tls.Server makes it) ends too,
// so both sides close (Node's onReadableStreamEnd). Also allowHalfOpen: true
// on the server, where the socket stays writable until it ends itself.
// Compared with Node.
import tls from "native:tls";
import type { TLSSocket } from "native:tls";
import type { AddressInfo } from "native:net";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import "native:string";
import { agent1Cert, agent1Key } from "./tls_keys.ts";

const lines: string[] = [];

function run(allowHalfOpen: boolean, next: () => void): void {
  const label = allowHalfOpen ? "halfOpen" : "default";
  const server = tls.createServer({ key: agent1Key, cert: agent1Cert, allowHalfOpen }, (socket: TLSSocket): void => {
    socket.on("end", (): void => {
      lines.push(label + " server end writable=" + socket.writable);
      if (allowHalfOpen) socket.end("bye");
    });
    // The server socket's 'close' races the client's across the connection; only the default one is ordered.
    if (!allowHalfOpen) socket.on("close", (): void => { lines.push(label + " server close"); });
  });
  server.listen(0, "127.0.0.1", (): void => {
    const client = tls.connect({ port: (server.address() as AddressInfo).port, host: "127.0.0.1", rejectUnauthorized: false }, (): void => {
      client.end();
    });
    let received = "";
    client.on("data", (chunk: Buffer): void => { received += chunk.toString(); });
    client.on("end", (): void => { lines.push(label + " client end received=" + received); });
    client.on("close", (): void => {
      lines.push(label + " client close");
      server.close(next);
    });
  });
}

run(false, (): void => {
  run(true, (): void => {
    let index = 0;
    while (index < lines.length) {
      console.log(lines[index]!);
      index += 1;
    }
  });
});
