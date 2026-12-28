// native:tls: the authorities the system trusts (KNOWN_ISSUES §173): the user's and the administrator's Keychain on macOS, the PEM files of
// /etc/ssl on Linux. How many there are is each machine's own, so what is printed is what holds in any: compared with Node.
import tls from "native:tls";
import type { TLSSocket } from "native:tls";
import type { AddressInfo } from "native:net";
import { X509Certificate } from "native:crypto";
import { console } from "native:console";
import "native:string";
import { goodCert, goodKey, middleCert, rootCert } from "./tls_attack_keys.ts";

const system = tls.getCACertificates("system");
let readable = 0;
for (const pem of system) if (new X509Certificate(pem).subject !== undefined) readable += 1;
console.log("every one is a certificate: " + (readable === system.length));
console.log("the same when asked again: " + (tls.getCACertificates("system").join() === system.join()));
console.log("not among the bundled: " + (tls.getCACertificates("bundled").length === tls.rootCertificates.length));

const server = tls.createServer({ key: goodKey, cert: goodCert + middleCert }, (socket: TLSSocket): void => { socket.end("hi"); });
server.on("tlsClientError", (): void => {});

function probe(label: string, port: number, next: () => void): void {
  let said = "";
  const socket = tls.connect({ port, host: "127.0.0.1", servername: "localhost" }, (): void => {
    said = "authorized=" + socket.authorized;
    socket.resume();
  });
  socket.on("error", (error: Error): void => { said = error.message; });
  socket.on("close", (): void => {
    console.log(label + ": " + said);
    next();
  });
}

server.listen(0, "127.0.0.1", (): void => {
  const port = (server.address() as AddressInfo).port;
  // An authority the system does not have is not trusted for having asked the system; one put beside the system's is.
  tls.setDefaultCACertificates(system);
  probe("the system's", port, (): void => {
    tls.setDefaultCACertificates(system.concat([rootCert]));
    probe("the system's and one more", port, (): void => { server.close(); });
  });
});
