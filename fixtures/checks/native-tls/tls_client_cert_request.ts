// native:tls server `requestCert` / client `key`+`cert` (TLS 1.3 client authentication, RSA) and `maxVersion`: what each
// side reports, compared with the Node. A: no client certificate, B: none but rejectUnauthorized false, C: trusted
// (agent1, signed by ca1) with data both ways and the peer certificate on the server, D: self-signed (agent2),
// I: signed by another CA (agent3, ca2); an "x" suffix runs it with rejectUnauthorized false. E, F and H (TLS 1.2) still differ
// from the Node (KNOWN_ISSUES 258): no TLS 1.2. Lines are sorted per scenario.
import tls from "native:tls";
import type { TLSSocket } from "native:tls";
import type { AddressInfo } from "native:net";
import { console } from "native:console";
import { setTimeout, clearTimeout } from "native:timers";
import { Buffer } from "native:buffer";
import "native:string";
import { agent1Cert, agent1Key, agent2Cert, agent2Key, agent3Cert, agent3Key, ca1Cert } from "./tls_keys.ts";

type Options = Record<string, unknown>;
const lines: string[] = [];
const merge = (base: Options, extra: Options): Options => Object.assign({}, base, extra);
const codeOf = (error: Error): string => String((error as Error & { code?: string }).code);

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
  server = tls.createServer(merge({ key: agent1Key, cert: agent1Cert }, serverOptions), (socket: TLSSocket): void => {
    const peer = socket.getPeerCertificate();
    const subject = peer.subject as { CN?: string } | undefined;
    seen.push("server secureConnection authorized=" + String(socket.authorized) + " error=" + String(socket.authorizationError) +
      " peerCN=" + String(subject === undefined ? "none" : subject.CN) + " protocol=" + String(socket.getProtocol()));
    socket.on("error", (error: Error): void => { seen.push("server socket error " + codeOf(error)); });
    socket.on("data", (chunk: Buffer): void => { seen.push("server got " + chunk.toString()); socket.end(); });
    socket.write("hello-client");
  });
  server.on("tlsClientError", (error: Error, socket: TLSSocket): void => {
    seen.push("server tlsClientError");
    // The code is OpenSSL's: the verify code for a chain it rejected, ERR_SSL_PEER_DID_NOT_RETURN_A_CERTIFICATE for none.
    seen.push("server tlsClientError code=" + codeOf(error));
    socket.destroy();
  });
  server.listen(0, "127.0.0.1", (): void => {
    const port = (server!.address() as AddressInfo).port;
    const client = tls.connect(merge({ port, host: "127.0.0.1", servername: "agent1", ca: [ca1Cert] }, clientOptions), (): void => {
      seen.push("client secureConnect protocol=" + String(client.getProtocol()));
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

const flush = (): void => {
  let at = 0;
  while (at < lines.length) { console.log(lines[at]!); at += 1; }
};

type Case = { label: string; server: Options; client: Options };
const ask = (reject: boolean): Options => ({ requestCert: true, rejectUnauthorized: reject, ca: [ca1Cert] });
const cases: Case[] = [
  { label: "A requestCert+reject, no client cert", server: ask(true), client: {} },
  { label: "B requestCert, reject=false, no client cert", server: ask(false), client: {} },
  { label: "C requestCert+reject, trusted client cert", server: ask(true), client: { key: agent1Key, cert: agent1Cert } },
  { label: "Cx requestCert, reject=false, trusted client cert", server: ask(false), client: { key: agent1Key, cert: agent1Cert } },
  { label: "D requestCert+reject, self-signed client cert", server: ask(true), client: { key: agent2Key, cert: agent2Cert } },
  { label: "Dx requestCert, reject=false, self-signed client cert", server: ask(false), client: { key: agent2Key, cert: agent2Cert } },
  { label: "I requestCert+reject, client cert of another CA", server: ask(true), client: { key: agent3Key, cert: agent3Cert } },
  { label: "Ix requestCert, reject=false, client cert of another CA", server: ask(false), client: { key: agent3Key, cert: agent3Cert } },
];

const runCases = (at: number, done: () => void): void => {
  if (at >= cases.length) { done(); return; }
  const item = cases[at]!;
  run(item.label, item.server, item.client, (): void => { runCases(at + 1, done); });
};

runCases(0, (): void => {
  run("E maxVersion TLSv1.2 both", { maxVersion: "TLSv1.2" }, { maxVersion: "TLSv1.2" }, (): void => {
    run("F server maxVersion TLSv1.2, client minVersion TLSv1.3", { maxVersion: "TLSv1.2" }, { minVersion: "TLSv1.3" }, (): void => {
      run("G requestCert=false control", {}, {}, (): void => {
        guard("H createSecureContext maxVersion TLSv1.2", (): void => { tls.createSecureContext({ maxVersion: "TLSv1.2" }); });
        flush();
      });
    });
  });
});
