// native:tls: when the SERVER emits 'secureConnection' the handshake is over, so the socket's
// `secureConnecting` is already false (Node), as on the client at 'secureConnect'. Compared with Node.
import tls from "native:tls";
import type { TLSSocket } from "native:tls";
import type { AddressInfo } from "native:net";
import { console } from "native:console";
import "native:string";
import { agent1Cert, agent1Key, ca1Cert } from "./tls_keys.ts";

const lines: string[] = [];
const describe = (who: string, socket: TLSSocket): void => {
  lines.push(who + " connecting=" + String(socket.connecting) + " secureConnecting=" + String(socket.secureConnecting) +
    " encrypted=" + String(socket.encrypted) + " authorized=" + String(socket.authorized));
};
const server = tls.createServer({ key: agent1Key, cert: agent1Cert }, (socket: TLSSocket): void => {
  describe("server secureConnection", socket);
  socket.on("secure", (): void => { describe("server secure", socket); });
  socket.end();
});

server.listen(0, "127.0.0.1", (): void => {
  const port = (server.address() as AddressInfo).port;
  const client = tls.connect({ port, host: "127.0.0.1", servername: "agent1", ca: [ca1Cert] }, (): void => {
    describe("client secureConnect", client);
    client.end();
  });
  client.on("close", (): void => {
    server.close((): void => {
      let at = 0;
      while (at < lines.length) {
        console.log(lines[at]!);
        at += 1;
      }
    });
  });
});
