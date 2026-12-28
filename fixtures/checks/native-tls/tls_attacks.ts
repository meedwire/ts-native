// native:tls: what a client does before a server that is not who it says, compared with Node.
// For each one: the default (the connection is refused, with this error), and `rejectUnauthorized: false` (kept, with
// `authorized` false and the reason). A refused server must never see a byte of what the client wrote.
import tls from "native:tls";
import net from "native:net";
import type { TLSSocket } from "native:tls";
import type { AddressInfo, Socket } from "native:net";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import {
  clientOnlyCert, clientOnlyKey, earlyCert, earlyKey, expiredCert, expiredKey, fakeCert, fakeKey, fakeMiddleCert, fakeRootCert, goodCert, goodKey,
  middleCert, otherNameCert, otherNameKey, rootCert, tamperedCert,
} from "./tls_attack_keys.ts";

interface Case { label: string; key: string; chain: string; servername?: string; }

const cases: Case[] = [
  { label: "honest", key: goodKey, chain: goodCert + middleCert },
  { label: "wrong name", key: otherNameKey, chain: otherNameCert + middleCert },
  { label: "honest certificate, another name asked", key: goodKey, chain: goodCert + middleCert, servername: "localhost.example" },
  { label: "expired", key: expiredKey, chain: expiredCert + middleCert },
  { label: "not yet valid", key: earlyKey, chain: earlyCert + middleCert },
  { label: "fake authority with the same names", key: fakeKey, chain: fakeCert + fakeMiddleCert + fakeRootCert },
  { label: "fake authority, root not sent", key: fakeKey, chain: fakeCert + fakeMiddleCert },
  { label: "incomplete chain", key: goodKey, chain: goodCert },
  { label: "tampered signature", key: goodKey, chain: tamperedCert + middleCert },
  { label: "a client's certificate", key: clientOnlyKey, chain: clientOnlyCert + middleCert },
];

function attempt(item: Case, reject: boolean, next: () => void): void {
  let received = 0;
  const server = tls.createServer({ key: item.key, cert: item.chain }, (socket: TLSSocket): void => {
    socket.on("data", (chunk: Buffer): void => { received += chunk.length; });
    socket.on("error", (): void => {});
    socket.on("end", (): void => { socket.end(); });
  });
  server.on("tlsClientError", (): void => {});
  server.listen(0, "127.0.0.1", (): void => {
    const port = (server.address() as AddressInfo).port;
    let said = "nothing";
    const client = tls.connect({ port, host: "127.0.0.1", servername: item.servername ?? "localhost", ca: [rootCert], rejectUnauthorized: reject }, (): void => {
      said = "connected authorized=" + client.authorized + " error=" + String(client.authorizationError);
      client.end();
    });
    client.write("a secret");
    client.on("error", (error: Error): void => { said = "refused " + String((error as Error & { code?: string }).code) + ": " + error.message; });
    client.on("close", (): void => {
      server.close((): void => {
        console.log(item.label + (reject ? "" : " (accepting anyone)") + ": " + said + ", server read " + received);
        next();
      });
    });
  });
}

// A server that answers the ClientHello with an older version: the client must not go on.
const answers: { label: string; version: number; }[] = [
  { label: "TLS 1.1", version: 2 },
  { label: "TLS 1.0", version: 1 },
  { label: "SSL 3.0", version: 0 },
];
function lowered(index: number): void {
  const item = answers[index];
  if (item === undefined) return;
  const server = net.createServer((socket: Socket): void => {
    socket.on("error", (): void => {});
    socket.once("data", (): void => {
      const body: number[] = [3, item.version];
      for (let i = 0; i < 32; i += 1) body.push(7);
      body.push(0, 0xc0, 0x13, 0);
      socket.write(Buffer.from([22, 3, item.version, 0, body.length + 4, 2, 0, 0, body.length].concat(body)));
    });
  });
  server.listen(0, "127.0.0.1", (): void => {
    const client = tls.connect({ port: (server.address() as AddressInfo).port, host: "127.0.0.1", rejectUnauthorized: false }, (): void => {
      console.log(item.label + ": connected");
      client.destroy();
    });
    client.on("error", (): void => { console.log(item.label + ": refused"); });
    client.on("close", (): void => { server.close((): void => { lowered(index + 1); }); });
  });
}

function run(index: number): void {
  const item = cases[index];
  if (item === undefined) { lowered(0); return; }
  attempt(item, true, (): void => { attempt(item, false, (): void => { run(index + 1); }); });
}
run(0);
