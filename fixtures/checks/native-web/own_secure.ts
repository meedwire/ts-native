// The program's own client over TLS: who it takes and who it refuses, for `https:` and for `wss:`. The authority is the system's file
// (SSL_CERT_FILE); Node gets it by NODE_EXTRA_CA_CERTS. web-own.test.ts runs it with that client and compares the two.
import { console } from "native:console";
import "native:string";
import { Buffer } from "native:buffer";
import { createHash } from "native:crypto";
import tls from "native:tls";
import type { TLSSocket } from "native:tls";
import type { AddressInfo } from "native:net";
import {
  clientOnlyCert, clientOnlyKey, expiredCert, expiredKey, fakeCert, fakeKey, fakeMiddleCert, goodCert, goodKey, middleCert, otherNameCert, otherNameKey, tamperedCert,
} from "../native-tls/tls_attack_keys.ts";

interface Case { label: string; key: string; chain: string; version?: "TLSv1.2" | "TLSv1.3"; host?: string; }

const cases: Case[] = [
  { label: "honest", key: goodKey, chain: goodCert + middleCert },
  { label: "honest, TLS 1.2", key: goodKey, chain: goodCert + middleCert, version: "TLSv1.2" },
  { label: "wrong name", key: otherNameKey, chain: otherNameCert + middleCert },
  { label: "wrong name, TLS 1.2", key: otherNameKey, chain: otherNameCert + middleCert, version: "TLSv1.2" },
  { label: "by its address", key: goodKey, chain: goodCert + middleCert, host: "127.0.0.1" },
  { label: "expired", key: expiredKey, chain: expiredCert + middleCert },
  { label: "fake authority", key: fakeKey, chain: fakeCert + fakeMiddleCert },
  { label: "incomplete chain", key: goodKey, chain: goodCert },
  { label: "tampered signature", key: goodKey, chain: tamperedCert + middleCert },
  { label: "a client's certificate", key: clientOnlyKey, chain: clientOnlyCert + middleCert },
];

const big = "0123456789abcdef".repeat(20000);

async function attempt(item: Case): Promise<void> {
  let read = 0;
  const names: string[] = [];
  const open: TLSSocket[] = [];
  const server = tls.createServer({ key: item.key, cert: item.chain, minVersion: item.version, maxVersion: item.version, ALPNProtocols: ["http/1.1"] }, (socket: TLSSocket): void => {
    open.push(socket);
    names.push(String(socket.servername) + "/" + String(socket.alpnProtocol));
    socket.on("error", (): void => {});
    socket.on("data", (chunk: Buffer): void => {
      // The closing frame may find the server gone.
      if (chunk[0] !== 0x88) read += 1;
      const head = chunk.toString("latin1");
      const key = /sec-websocket-key: (.*)\r\n/i.exec(head);
      if (key !== null) {
        const accept = createHash("sha1").update(key[1]! + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
        socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n");
        socket.write(Buffer.concat([Buffer.from([0x81, 4]), Buffer.from("fine")]));
        socket.end(Buffer.from([0x88, 2, 3, 232]));
      } else if (head.startsWith("GET ")) {
        socket.write("HTTP/1.1 200 OK\r\nContent-Length: " + big.length + "\r\n\r\n");
        socket.write(big);
      }
    });
  });
  server.on("tlsClientError", (): void => {});
  await new Promise<void>((resolve): void => { server.listen(0, "127.0.0.1", (): void => resolve()); });
  const where = (item.host ?? "localhost") + ":" + (server.address() as AddressInfo).port;
  let said = "";
  try {
    for (let index = 0; index < 2; index += 1) {
      const response = await fetch("https://" + where + "/");
      const text = await response.text();
      said += response.status + " " + (text === big) + ", ";
    }
  } catch (error) {
    said += (error instanceof Error ? error.name + " " + (error.cause instanceof Error) : "?") + ", ";
  }
  said += await new Promise<string>((resolve): void => {
    const socket = new WebSocket("wss://" + where + "/");
    let events = "";
    socket.onopen = (): void => { events += "open "; };
    socket.onmessage = (event: MessageEvent): void => { events += String(event.data) + " "; };
    // Node 22 has no 'close' after this one.
    socket.onerror = (): void => { resolve(events + "error"); };
    socket.onclose = (event: CloseEvent): void => { resolve(events + event.code + " " + event.wasClean); };
  });
  console.log(item.label + ": " + said + "; requests the server read: " + read + (read === 0 ? "" : "; " + names.join(" ")));
  for (const socket of open) socket.destroy();
  await new Promise<void>((resolve): void => { server.close((): void => resolve()); });
}

async function main(): Promise<void> {
  for (const item of cases) await attempt(item);
}
void main();
