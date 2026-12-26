// tls.Server#addContext: the certificate follows the client's SNI (the last
// added match wins, `*` is one label), the default one otherwise; the X.509
// v1 certificates (agent2, agent3) parse, and a cert file's chain (agent6 and
// ca3) is sent after the leaf. Compared with Node.
import tls from "native:tls";
import type { TLSSocket } from "native:tls";
import type { AddressInfo } from "native:net";
import { console } from "native:console";
import "native:string";
import { agent1Cert, agent1Key, agent2Cert, agent2Key, agent3Cert, agent3Key, agent6Cert, agent6Key, ca1Cert, ca2Cert } from "./tls_keys.ts";

const lines: string[] = [];
const server = tls.createServer({ key: agent2Key, cert: agent2Cert }, (socket: TLSSocket): void => {
  lines.push("  server servername=" + socket.servername);
  socket.end();
});
server.addContext("a.example.com", { key: agent1Key, cert: agent1Cert });
server.addContext("*.test.com", { key: agent3Key, cert: agent3Cert });
server.addContext("chain.example.com", tls.createSecureContext({ key: agent6Key, cert: agent6Cert }));
const missing = ((): string => { try { server.addContext("", {}); return "no error"; } catch (error) { return error instanceof Error ? (error as Error & { code?: string }).code + " " + error.message : "?"; } })();
lines.push("empty servername " + missing);

const cases: [string, string][] = [["a.example.com", ca1Cert], ["b.test.com", ca2Cert], ["a.b.test.com", ca2Cert], ["c.wrong.com", ca1Cert], ["chain.example.com", ca1Cert]];
server.listen(0, "127.0.0.1", (): void => {
  const port = (server.address() as AddressInfo).port;
  const run = (index: number): void => {
    if (index >= cases.length) {
      server.close((): void => {
        let at = 0;
        while (at < lines.length) {
          console.log(lines[at]!);
          at += 1;
        }
      });
      return;
    }
    const entry = cases[index]!;
    const client = tls.connect({ port, host: "127.0.0.1", servername: entry[0], ca: [entry[1]], rejectUnauthorized: false }, (): void => {
      const cert = client.getPeerCertificate() as { subject?: { CN?: string }; issuer?: { CN?: string } };
      lines.push(entry[0] + " CN=" + (cert.subject ?? {}).CN + " issuer=" + (cert.issuer ?? {}).CN + " error=" + client.authorizationError);
      client.end();
    });
    client.on("close", (): void => { run(index + 1); });
  };
  run(0);
});
