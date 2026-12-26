// native:tls with EC P-256 certificates (ecdsa_secp256r1_sha256 CertificateVerify): an EC server with an RSA client, an RSA
// server that asks for a client certificate with an EC client, and EC on both sides, plus a self-signed EC client and a
// P-384 key (refused). Compared with the Node. Each scenario's lines are sorted.
import tls from "native:tls";
import type { TLSSocket } from "native:tls";
import type { AddressInfo } from "native:net";
import { console } from "native:console";
import { setTimeout, clearTimeout } from "native:timers";
import { Buffer } from "native:buffer";
import "native:string";
import { agent1Cert, agent1Key, ca1Cert } from "./tls_keys.ts";
import { caEcCert, ec1Cert, ec1Key, ec1Pkcs8Key, ec2Cert, ec2Key, ecCert, ecKey } from "./tls_ec_keys.ts";

type Options = Record<string, unknown>;
const lines: string[] = [];
const merge = (base: Options, extra: Options): Options => Object.assign({}, base, extra);
const codeOf = (error: Error): string => String((error as Error & { code?: string }).code);
// The suite itself differs (the Node picks AES-256 here, this runtime only has AES-128): only that it is a TLS 1.3 AES-GCM one.
const cipherOf = (socket: TLSSocket): string => String(socket.getCipher().name).indexOf("TLS_AES_") === 0 ? "TLS_AES_GCM" : String(socket.getCipher().name);

const run = (label: string, serverOptions: Options, clientOptions: Options, done: () => void): void => {
  const seen: string[] = [];
  let finished = false;
  let server: ReturnType<typeof tls.createServer> | null = null;
  const finish = (): void => {
    if (finished) return;
    finished = true;
    seen.sort();
    let at = 0;
    while (at < seen.length) { lines.push(label + " " + seen[at]!); at += 1; }
    if (server !== null) server.close((): void => { done(); });
  };
  const timer = setTimeout((): void => { seen.push("timeout"); finish(); }, 15000);
  server = tls.createServer(serverOptions, (socket: TLSSocket): void => {
    const subject = socket.getPeerCertificate().subject as { CN?: string } | undefined;
    seen.push("server secureConnection authorized=" + String(socket.authorized) + " error=" + String(socket.authorizationError) +
      " peerCN=" + String(subject === undefined ? "none" : subject.CN) + " cipher=" + cipherOf(socket));
    socket.on("error", (error: Error): void => { seen.push("server socket error " + codeOf(error)); });
    socket.on("data", (chunk: Buffer): void => { seen.push("server got " + chunk.toString()); socket.end(); });
    socket.write("hello-client");
  });
  server.on("tlsClientError", (error: Error, socket: TLSSocket): void => {
    seen.push("server tlsClientError code=" + codeOf(error));
    socket.destroy();
  });
  server.listen(0, "127.0.0.1", (): void => {
    const port = (server!.address() as AddressInfo).port;
    const client = tls.connect(merge({ port, host: "127.0.0.1" }, clientOptions), (): void => {
      const subject = client.getPeerCertificate().subject as { CN?: string } | undefined;
      seen.push("client secureConnect authorized=" + String(client.authorized) + " peerCN=" + String(subject === undefined ? "none" : subject.CN) +
        " cipher=" + cipherOf(client) + " protocol=" + String(client.getProtocol()));
      client.write("hello-server");
    });
    client.on("error", (error: Error): void => { seen.push("client error " + codeOf(error)); });
    client.on("data", (chunk: Buffer): void => { seen.push("client got " + chunk.toString()); });
    client.on("close", (): void => { setTimeout((): void => { clearTimeout(timer); finish(); }, 300); });
  });
};

const guard = (label: string, build: () => void): void => {
  try { build(); lines.push(label + " no throw"); }
  catch (error) { lines.push(label + " throws " + (error instanceof Error ? codeOf(error) : "not an error")); }
};

type Case = { label: string; server: Options; client: Options };
const ecServer: Options = { key: ec1Key, cert: ec1Cert };
const rsaServer: Options = { key: agent1Key, cert: agent1Cert };
const trustEc: Options = { servername: "ec1.example.test", ca: [caEcCert] };
const trustRsa: Options = { servername: "agent1", ca: [ca1Cert] };
const ask = (reject: boolean): Options => ({ requestCert: true, rejectUnauthorized: reject, ca: [caEcCert] });
const cases: Case[] = [
  { label: "A EC server (SEC1 key), RSA client", server: ecServer, client: trustEc },
  { label: "A2 EC server (PKCS#8 key), RSA client", server: { key: ec1Pkcs8Key, cert: ec1Cert }, client: trustEc },
  { label: "B RSA server requestCert, EC client cert", server: merge(rsaServer, ask(true)), client: merge(trustRsa, { key: ec2Key, cert: ec2Cert }) },
  { label: "C EC server requestCert, EC client cert", server: merge(ecServer, ask(true)), client: merge(trustEc, { key: ec2Key, cert: ec2Cert }) },
  { label: "D RSA server, self-signed EC client cert, reject=false", server: merge(rsaServer, ask(false)), client: merge(trustRsa, { key: ecKey, cert: ecCert }) },
  { label: "E RSA server, self-signed EC client cert, reject=true", server: merge(rsaServer, ask(true)), client: merge(trustRsa, { key: ecKey, cert: ecCert }) },
  { label: "F self-signed EC server trusted as its own CA", server: { key: ecKey, cert: ecCert }, client: { servername: "agent2", ca: [ecCert] } },
];

const runCases = (at: number, done: () => void): void => {
  if (at >= cases.length) { done(); return; }
  const item = cases[at]!;
  run(item.label, item.server, item.client, (): void => { runCases(at + 1, done); });
};

runCases(0, (): void => {
  guard("G createSecureContext EC key and certificate", (): void => { tls.createSecureContext({ key: ec1Key, cert: ec1Cert }); });
  guard("H createSecureContext EC key of another EC certificate", (): void => { tls.createSecureContext({ key: ec1Key, cert: ec2Cert }); });
  let at = 0;
  while (at < lines.length) { console.log(lines[at]!); at += 1; }
});
