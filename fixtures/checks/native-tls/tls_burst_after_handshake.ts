// native:tls: the client writes 300 KB from 'secureConnect', in a loop on
// write()/'drain', so its Finished reaches the server in one read with tens of
// KB of application data after it (the handshake's residual, KNOWN_ISSUES
// §164). Both sides are in this process. The server counts to 'end'.
// Compared with Node.
import tls from "native:tls";
import type { TLSSocket } from "native:tls";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import { agent1Cert, agent1Key } from "./tls_keys.ts";

const total = 300 * 1024;
const server = tls.createServer({ key: agent1Key, cert: agent1Cert }, (conn: TLSSocket): void => {
  let received = 0;
  conn.on("data", (chunk: Buffer): void => {
    received += chunk.length;
  });
  conn.on("end", (): void => {
    console.log("server received " + received + " of " + total);
    conn.end();
    server.close();
  });
});

server.listen(0, "127.0.0.1", (): void => {
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  const chunk = Buffer.alloc(1024, "x");
  let sent = 0;
  let sawBackpressure = false;
  const conn = tls.connect({ port, host: "127.0.0.1", rejectUnauthorized: false }, (): void => {
    const write = (): void => {
      while (sent < total) {
        sent += chunk.length;
        if (!conn.write(chunk)) {
          sawBackpressure = true;
          conn.once("drain", write);
          return;
        }
      }
      conn.end();
    };
    write();
  });
  conn.on("close", (): void => {
    console.log("client sent " + sent + " backpressure " + sawBackpressure);
  });
});
