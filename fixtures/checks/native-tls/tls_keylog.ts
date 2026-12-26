// native:tls 'keylog': the NSS key log lines OpenSSL hands Node in a TLS 1.3
// handshake, on the client socket and on the server ('keylog', line, socket):
// the labels in OpenSSL's order for each side, the line format
// ("LABEL client_random secret\n", a Buffer), the same ClientHello random on
// both sides and each secret equal to the other side's. Secret lengths depend on
// the negotiated suite and are not printed. Compared with Node.
import tls from "native:tls";
import type { TLSSocket } from "native:tls";
import type { AddressInfo } from "native:net";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import "native:string";
import { Map } from "native:map";
import { agent2Cert, agent2Key } from "./tls_keys.ts";

const serverLines: string[] = [];
const clientLines: string[] = [];
const serverSecrets = new Map<string, string>();
const clientSecrets = new Map<string, string>();
const randoms: string[] = [];

function parse(line: Buffer, out: string[], secrets: Map<string, string>): void {
  const text = line.toString();
  const fields = text.trimEnd().split(" ");
  out.push(fields[0] + (text.endsWith("\n") ? "" : " (no newline)") + (fields.length === 3 ? "" : " (fields " + fields.length + ")"));
  if (randoms.indexOf(fields[1]) < 0) randoms.push(fields[1]);
  secrets.set(fields[0], fields[2]);
}

const server = tls.createServer({ key: agent2Key, cert: agent2Cert, minVersion: "TLSv1.3", maxVersion: "TLSv1.3" }, (socket: TLSSocket): void => {
  socket.end("bye");
});
server.on("keylog", (line: Buffer, socket: TLSSocket): void => {
  parse(line, serverLines, serverSecrets);
  if (socket.encrypted !== true) serverLines.push("not encrypted");
});
server.listen(0, (): void => {
  const client = tls.connect({ port: (server.address() as AddressInfo).port, rejectUnauthorized: false });
  client.on("keylog", (line: Buffer): void => { parse(line, clientLines, clientSecrets); });
  client.on("data", (): void => {});
  client.on("close", (): void => {
    server.close();
    console.log("server: " + serverLines.join(" | "));
    console.log("client: " + clientLines.join(" | "));
    console.log("one client random of 64 hex digits: " + (randoms.length === 1 && /^[0-9a-f]{64}$/.test(randoms[0])));
    const same: string[] = [];
    for (const label of serverLines) same.push(label + "=" + (serverSecrets.get(label) === clientSecrets.get(label)));
    console.log("same secret on both sides: " + same.join(" "));
  });
});
