// native:tls: a server-side TLSSocket made by hand (isServer + secureContext,
// over an accepted net.Socket, 200 ms late) that receives bytes that are no
// TLS record. Node's OpenSSL rejects the record header at once: '_tlsError',
// then 'close' with an error; nothing is left waiting. Compared with Node.
import tls from "native:tls";
import net from "native:net";
import type { Socket } from "native:net";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import { setTimeout } from "native:timers";
import { agent1Cert, agent1Key } from "./tls_keys.ts";

const lines: string[] = [];
const server = net.createServer((raw: Socket): void => {
  setTimeout((): void => {
    const socket = new tls.TLSSocket(raw, { isServer: true, secureContext: tls.createSecureContext({ key: agent1Key, cert: agent1Cert }) });
    socket.on("_tlsError", (): void => { lines.push("_tlsError"); });
    socket.on("secure", (): void => { lines.push("secure (unexpected)"); });
    socket.on("close", (hadError: boolean): void => {
      lines.push("close hadError=" + hadError);
      server.close();
      let index = 0;
      while (index < lines.length) {
        console.log(lines[index]!);
        index += 1;
      }
    });
  }, 200);
});

server.listen(0, "127.0.0.1", (): void => {
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  const client = net.connect(port, "127.0.0.1", (): void => {
    client.write(Buffer.alloc(1024, 42));
  });
  client.on("error", (): void => {});
  client.resume();
});
