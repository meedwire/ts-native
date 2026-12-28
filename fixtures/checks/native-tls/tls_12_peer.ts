// One conversation of tls_12.ts, tls_12_attacks.ts and tls_attack_curves.ts: what the two ends say of it, with someone between them when the
// case changes the handshake.
import tls from "native:tls";
import net from "native:net";
import type { TLSSocket } from "native:tls";
import type { AddressInfo, Socket } from "native:net";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import { JSON } from "native:json";
import "native:string";
import { goodCert, goodKey, middleCert, rootCert } from "./tls_attack_keys.ts";
import { rsaCert } from "./tls_12_keys.ts";

export type Options = Record<string, unknown>;
/** Changes what goes one way (`fromClient`); a chunk is whole records. */
export type Change = (fromClient: boolean, bytes: Buffer) => Buffer;
/** `size`: the bytes each end sends, more than a record. */
export interface Case { label: string; server?: Options; client?: Options; change?: Change; codes?: boolean; size?: number; }

export const merge = (base: Options, extra: Options | undefined): Options => Object.assign({}, base, extra ?? {});
export const only12: Options = { maxVersion: "TLSv1.2" };
const codeOf = (error: Error): string => String((error as Error & { code?: string }).code);

function attempt(item: Case, next: () => void): void {
  const size = item.size ?? 20000;
  const seen: string[] = [];
  const material: string[] = [];
  let received = 0;
  const server = tls.createServer(merge({ key: goodKey, cert: goodCert + middleCert }, item.server), (socket: TLSSocket): void => {
    const peer = socket.getPeerCertificate();
    const subject = peer.subject as { CN?: string } | undefined;
    seen.push("server " + String(socket.getProtocol()) + " alpn=" + String(socket.alpnProtocol) + " authorized=" + String(socket.authorized) +
      " error=" + String(socket.authorizationError) + " peer=" + String(subject === undefined ? "none" : subject.CN));
    material.push(socket.exportKeyingMaterial(32, "label", Buffer.from("context")).toString("hex"));
    socket.on("error", (): void => {});
    socket.on("data", (chunk: Buffer): void => {
      received += chunk.length;
      if (received === size) socket.end(Buffer.alloc(size, 98));
    });
  });
  server.on("tlsClientError", (error: Error): void => { seen.push("server refused" + (item.codes === true ? " " + codeOf(error) : "")); });
  server.listen(0, "127.0.0.1", (): void => {
    const direct = (server.address() as AddressInfo).port;
    const finish = (): void => {
      seen.sort();
      for (const line of seen) console.log(item.label + ": " + line);
      if (material.length === 2) console.log(item.label + ": same exported material " + String(material[0] === material[1]));
      next();
    };
    // The server may hear of a client that gave up only after it: its word is waited for.
    const close = (): void => {
      if (seen.some((line) => line.startsWith("server"))) server.close(finish);
      else server.once("tlsClientError", (): void => { server.close(finish); });
    };
    const open = (port: number, done: () => void): void => {
      let back = 0;
      const client = tls.connect(merge({ port, host: "127.0.0.1", servername: "localhost", ca: [rootCert, rsaCert] }, item.client), (): void => {
        const cipher = client.getCipher();
        const version = String(client.getProtocol());
        // The two do not choose the same suite in TLS 1.3.
        seen.push("client " + version + (version === "TLSv1.2" ? " " + cipher.name + " " + cipher.standardName + " " + JSON.stringify(client.getEphemeralKeyInfo()) : ""));
        material.push(client.exportKeyingMaterial(32, "label", Buffer.from("context")).toString("hex"));
        client.write(Buffer.alloc(size, 97));
      });
      client.on("data", (chunk: Buffer): void => { back += chunk.length; });
      client.on("error", (error: Error): void => { seen.push("client refused" + (item.codes === true ? " " + codeOf(error) : "")); });
      client.on("close", (): void => { seen.push("data " + received + " " + back); done(); });
    };
    const change = item.change;
    if (change === undefined) { open(direct, close); return; }
    const between = net.createServer((near: Socket): void => {
      const far = net.connect(direct, "127.0.0.1");
      near.on("data", (bytes: Buffer): void => { far.write(change(true, bytes)); });
      far.on("data", (bytes: Buffer): void => { near.write(change(false, bytes)); });
      near.on("error", (): void => {});
      far.on("error", (): void => {});
      near.on("close", (): void => { far.end(); });
      far.on("close", (): void => { near.end(); });
    });
    between.listen(0, "127.0.0.1", (): void => {
      open((between.address() as AddressInfo).port, (): void => { between.close(close); });
    });
  });
}
/** One after the other. */
export function runCases(cases: Case[], index = 0): void {
  const item = cases[index];
  if (item !== undefined) attempt(item, (): void => { runCases(cases, index + 1); });
}
