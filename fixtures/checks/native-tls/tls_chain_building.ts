// native:tls: how a client gets from the presented chain to a trusted root, compared with Node.
// - A presented CA that is also a trusted root under another signature (a cross-certificate, what Google and others
//   send) ends the chain at the trusted one: its old issuer does not have to be trusted.
// - A certificate that is not a CA cannot issue another one, and a CA's pathlen is a limit.
import tls from "native:tls";
import type { TLSSocket } from "native:tls";
import type { AddressInfo } from "native:net";
import { console } from "native:console";
import {
  leafCert, leafKey, leafOfNotCaCert, leafOfNotCaKey, middleCert, newRootCert, newRootCrossCert, notCaCert, oldRootCert,
  pathlenZeroCert, subCaCert, tooDeepLeafCert, tooDeepLeafKey,
} from "./tls_chain_keys.ts";

interface Case { label: string; key: string; chain: string; ca: string[]; }

const cases: Case[] = [
  { label: "cross-certificate, new root trusted", key: leafKey, chain: leafCert + middleCert + newRootCrossCert, ca: [newRootCert] },
  { label: "cross-certificate, old root trusted", key: leafKey, chain: leafCert + middleCert + newRootCrossCert, ca: [oldRootCert] },
  { label: "both roots trusted", key: leafKey, chain: leafCert + middleCert + newRootCrossCert, ca: [oldRootCert, newRootCert] },
  { label: "without the cross-certificate", key: leafKey, chain: leafCert + middleCert, ca: [newRootCert] },
  { label: "intermediate missing", key: leafKey, chain: leafCert, ca: [newRootCert] },
  { label: "issuer is not a CA", key: leafOfNotCaKey, chain: leafOfNotCaCert + notCaCert, ca: [newRootCert] },
  { label: "pathlen exceeded", key: tooDeepLeafKey, chain: tooDeepLeafCert + subCaCert + pathlenZeroCert, ca: [newRootCert] },
];

function run(index: number): void {
  const item = cases[index];
  if (item === undefined) return;
  const server = tls.createServer({ key: item.key, cert: item.chain }, (socket: TLSSocket): void => { socket.end(); });
  server.on("tlsClientError", (): void => {});
  server.listen(0, "127.0.0.1", (): void => {
    const port = (server.address() as AddressInfo).port;
    const client = tls.connect({ port, host: "127.0.0.1", servername: "localhost", ca: item.ca, rejectUnauthorized: false }, (): void => {
      console.log(item.label + ": authorized=" + client.authorized + " error=" + String(client.authorizationError));
      client.end();
    });
    client.on("close", (): void => { server.close((): void => { run(index + 1); }); });
  });
}
run(0);
