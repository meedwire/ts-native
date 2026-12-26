// native:tls: the server's `ca` completes the chain it sends. `cert` carries only the leaf (agent6) and `ca` the
// intermediate (ca3); OpenSSL's auto-chain sends the leaf plus ca3, so a client that trusts only the root (ca1)
// verifies the chain (authorized) and sees the intermediate as issuerCertificate. Without `ca` the client has
// no way to reach ca1 (UNABLE_TO_VERIFY_LEAF_SIGNATURE). Compared with Node.
import tls from "native:tls";
import type { TLSSocket } from "native:tls";
import type { AddressInfo } from "native:net";
import { console } from "native:console";
import "native:string";
import { agent6Cert, agent6Key, ca1Cert } from "./tls_keys.ts";

const lines: string[] = [];
const blocks = agent6Cert.split(/(?=-----BEGIN CERTIFICATE-----)/);
lines.push("blocks in agent6 cert file: " + blocks.length);
const leaf = blocks[0]!;
const intermediate = blocks[1]!;

function serve(label: string, ca: string | undefined, next: () => void): void {
  const server = tls.createServer({ key: agent6Key, cert: leaf, ca }, (socket: TLSSocket): void => { socket.end(); });
  server.listen(0, "127.0.0.1", (): void => {
    const port = (server.address() as AddressInfo).port;
    const client = tls.connect({ port, host: "127.0.0.1", ca: [ca1Cert], rejectUnauthorized: false, checkServerIdentity: (): Error | undefined => undefined }, (): void => {
      const detailed = client.getPeerCertificate(true);
      const issuer = detailed.issuerCertificate;
      lines.push(label + ": authorized=" + client.authorized + " error=" + String(client.authorizationError) + " issuer=" + (issuer === undefined ? "none" : String(issuer.subject.CN)));
      client.end();
    });
    client.on("close", (): void => { server.close((): void => { next(); }); });
  });
}

serve("ca=intermediate", intermediate, (): void => {
  serve("no ca", undefined, (): void => {
    let at = 0;
    while (at < lines.length) {
      console.log(lines[at]!);
      at += 1;
    }
  });
});
