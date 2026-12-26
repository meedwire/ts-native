// native:tls: the CA store (KNOWN_ISSUES §173). rootCertificates and
// getCACertificates('bundled' | 'default' | 'extra'), their errors, and
// setDefaultCACertificates: with ca1 as the default store a connection without
// `ca` trusts agent1; with the bundled roots back it does not. Compared with Node.
import tls from "native:tls";
import type { TLSSocket } from "native:tls";
import { console } from "native:console";
import process from "native:process";
import { agent1Cert, agent1Key, ca1Cert } from "./tls_keys.ts";

function failure(run: () => void): string {
  try {
    run();
    return "no error";
  } catch (error) {
    if (error instanceof Error) return (error as Error & { code?: string }).code + " " + error.message;
    return "not an Error";
  }
}

console.log("roots " + tls.rootCertificates.length + " bundled " + tls.getCACertificates("bundled").length);
// The default store is the bundled roots, NODE_EXTRA_CA_CERTS and, with NODE_USE_SYSTEM_CA=1, the system's.
const withSystem = process.env.NODE_USE_SYSTEM_CA === "1" ? tls.getCACertificates("system").length : 0;
const expected = tls.getCACertificates("bundled").length + tls.getCACertificates("extra").length + withSystem;
console.log("default consistent " + (tls.getCACertificates().length === expected) + " " + (tls.getCACertificates("default").length === expected) + " extra " + tls.getCACertificates("extra").length);
// @ts-expect-error: invalid on purpose.
console.log("type number: " + failure((): void => { tls.getCACertificates(1); }));
// @ts-expect-error: invalid on purpose.
console.log("type foo: " + failure((): void => { tls.getCACertificates("foo"); }));
// @ts-expect-error: invalid on purpose.
console.log("set string: " + failure((): void => { tls.setDefaultCACertificates("x"); }));
// @ts-expect-error: invalid on purpose.
console.log("set [1]: " + failure((): void => { tls.setDefaultCACertificates([1]); }));

const server = tls.createServer({ key: agent1Key, cert: agent1Cert }, (socket: TLSSocket): void => {
  socket.end("hi");
});

function probe(label: string, port: number, next: () => void): void {
  const socket = tls.connect({ port, host: "127.0.0.1", servername: "agent1", rejectUnauthorized: false }, (): void => {
    console.log(label + " authorized=" + socket.authorized + " error=" + socket.authorizationError);
    socket.resume();
  });
  socket.on("close", next);
}

server.listen(0, "127.0.0.1", (): void => {
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  probe("bundled", port, (): void => {
    tls.setDefaultCACertificates([ca1Cert, ca1Cert]);
    console.log("after set default " + tls.getCACertificates("default").length + " bundled " + tls.getCACertificates("bundled").length);
    probe("ca1 default", port, (): void => {
      tls.setDefaultCACertificates(tls.rootCertificates);
      console.log("after reset default " + tls.getCACertificates().length);
      probe("roots again", port, (): void => {
        server.close();
      });
    });
  });
});
