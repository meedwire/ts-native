// native:tls ALPN: the SERVER's preference order decides (OpenSSL's SSL_select_next_proto(server, client)),
// not the order the client offered. Server [a, b, c] with client [c, b, e] negotiates "b" (the client's first
// choice "c" loses); a client whose only match is the server's last entry gets it. Compared with Node.
import tls from "native:tls";
import type { TLSSocket } from "native:tls";
import type { AddressInfo } from "native:net";
import { console } from "native:console";
import "native:string";
import { agent1Cert, agent1Key, ca1Cert } from "./tls_keys.ts";

const lines: string[] = [];
const server = tls.createServer({ key: agent1Key, cert: agent1Cert, ALPNProtocols: ["a", "b", "c"] }, (socket: TLSSocket): void => {
  lines.push("  server alpn=" + String(socket.alpnProtocol));
  socket.end();
});

const offers: string[][] = [["c", "b", "e"], ["e", "c"], ["b", "a"]];
server.listen(0, "127.0.0.1", (): void => {
  const port = (server.address() as AddressInfo).port;
  const run = (index: number): void => {
    if (index >= offers.length) {
      server.close((): void => {
        let at = 0;
        while (at < lines.length) {
          console.log(lines[at]!);
          at += 1;
        }
      });
      return;
    }
    const offer = offers[index]!;
    const client = tls.connect({ port, host: "127.0.0.1", servername: "agent1", ca: [ca1Cert], ALPNProtocols: offer }, (): void => {
      lines.push("client offers " + offer.join(",") + " alpn=" + String(client.alpnProtocol));
      client.end();
    });
    client.on("close", (): void => { run(index + 1); });
  };
  run(0);
});
