// native:tls: an echo server (agent1, issued by ca1) and three clients, one
// after the other: trusting ca1 with servername agent1 (authorized), without a
// CA and rejectUnauthorized false (authorizationError), and without a CA under
// the default (the 'error' Node reports). Then checkServerIdentity on plain
// certificate objects. Compared with Node; logs are printed at the end.
import tls from "native:tls";
import type { PeerCertificate, TLSSocket } from "native:tls";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import { agent1Cert, agent1Key, ca1Cert } from "./tls_keys.ts";

const lines: string[] = [];
const serverLines: string[] = [];

function text(value: unknown): string {
  return value === null ? "null" : value === undefined ? "undefined" : typeof value === "string" ? value : "" + value;
}

const server = tls.createServer({ key: agent1Key, cert: agent1Cert, ALPNProtocols: ["http/1.1"] }, (socket: TLSSocket): void => {
  serverLines.push("server secureConnection servername=" + text(socket.servername) + " alpn=" + text(socket.alpnProtocol) +
    " protocol=" + text(socket.getProtocol()));
  socket.on("data", (chunk: Buffer): void => {
    socket.write(Buffer.concat([Buffer.from("echo:"), chunk]));
  });
  socket.on("end", (): void => {
    socket.end();
  });
});

function trusted(port: number, next: () => void): void {
  const socket = tls.connect({ port, host: "127.0.0.1", servername: "agent1", ca: ca1Cert, ALPNProtocols: ["http/1.1"] }, (): void => {
    lines.push("trusted secureConnect authorized=" + socket.authorized + " error=" + text(socket.authorizationError) +
      " alpn=" + text(socket.alpnProtocol) + " protocol=" + text(socket.getProtocol()) + " encrypted=" + socket.encrypted);
    const cert = socket.getPeerCertificate() as PeerCertificate;
    lines.push("trusted peer subject.CN=" + text(cert.subject.CN) + " O=" + text(cert.subject.O) + " issuer.CN=" + text(cert.issuer.CN) +
      " valid_to=" + cert.valid_to + " ca=" + cert.ca + " raw=" + cert.raw.length);
    socket.write("hello");
  });
  let received = "";
  socket.on("data", (chunk: Buffer): void => {
    received += chunk.toString();
    if (received === "echo:hello") socket.end();
  });
  socket.on("close", (hadError: boolean): void => {
    lines.push("trusted close received=" + received + " hadError=" + hadError);
    next();
  });
}

function permissive(port: number, next: () => void): void {
  const socket = tls.connect({ port, host: "127.0.0.1", rejectUnauthorized: false }, (): void => {
    lines.push("permissive secureConnect authorized=" + socket.authorized + " error=" + text(socket.authorizationError) +
      " alpn=" + text(socket.alpnProtocol));
    socket.end("bye");
  });
  let received = "";
  socket.on("data", (chunk: Buffer): void => {
    received += chunk.toString();
  });
  socket.on("close", (): void => {
    lines.push("permissive close received=" + received);
    next();
  });
}

function strict(port: number, next: () => void): void {
  const socket = tls.connect({ port, host: "127.0.0.1", servername: "agent1" }, (): void => {
    lines.push("strict secureConnect (unexpected)");
  });
  socket.on("error", (error: Error): void => {
    const code = (error as Error & { code?: string }).code;
    lines.push("strict error code=" + text(code) + " message=" + error.message);
  });
  socket.on("close", (): void => {
    lines.push("strict close");
    next();
  });
}

function peer(cn: string | undefined, altnames: string | undefined): PeerCertificate {
  const cert: PeerCertificate = {
    subject: {}, issuer: {}, valid_from: "", valid_to: "", ca: false, raw: Buffer.alloc(0),
    fingerprint: "", fingerprint256: "", fingerprint512: "", serialNumber: "",
  };
  if (cn !== undefined) cert.subject.CN = cn;
  if (altnames !== undefined) cert.subjectaltname = altnames;
  return cert;
}

function identity(): void {
  const cases: { host: string; cert: PeerCertificate }[] = [
    { host: "a.com", cert: peer("a.com", undefined) },
    { host: "a.com", cert: peer("b.com", undefined) },
    { host: "a.com.", cert: peer("a.com", undefined) },
    { host: "8.8.8.8", cert: peer("8.8.8.8", undefined) },
    { host: "8.8.8.8", cert: peer("8.8.8.8", "IP Address:8.8.8.8") },
    { host: "b.a.com", cert: peer("a.com", "DNS:*.a.com") },
    { host: "a.b.a.com", cert: peer("a.com", "DNS:*.a.com") },
    { host: "bar.com", cert: peer("b.com", "DNS:foo.com, DNS:*.bar.com") },
    { host: "x.bar.com", cert: peer("b.com", "DNS:foo.com, DNS:*.bar.com") },
    { host: "Xn--ex.bar.com", cert: peer("b.com", "DNS:xn--ex.bar.com") },
    { host: "localhost", cert: peer(undefined, undefined) },
    { host: "::1", cert: peer(undefined, "IP Address:0:0:0:0:0:0:0:1") },
    { host: "baz.com", cert: peer("baz.com", "URI:http://baz.com/") },
  ];
  let index = 0;
  while (index < cases.length) {
    const entry = cases[index]!;
    const error = tls.checkServerIdentity(entry.host, entry.cert);
    lines.push("identity " + entry.host + " -> " + (error === undefined ? "ok" : text((error as Error & { code?: string }).code) + " " + error.message));
    index += 1;
  }
}

server.listen(0, "127.0.0.1", (): void => {
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  trusted(port, (): void => {
    permissive(port, (): void => {
      strict(port, (): void => {
        server.close((): void => {
          identity();
          let index = 0;
          while (index < lines.length) {
            console.log(lines[index]!);
            index += 1;
          }
          index = 0;
          while (index < serverLines.length) {
            console.log(serverLines[index]!);
            index += 1;
          }
        });
      });
    });
  });
});
