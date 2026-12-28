/** The TLS 1.2 handshake: both ends against each other, each against the local OpenSSL, and against someone who changes what goes between them. */
import { expect, test } from "bun:test";
import { spawn, type ChildProcess } from "node:child_process";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";
import { liveAllocations } from "../../../testing/native-modules";
import { Authority, CLIENT, OPENSSL, SERVER, type Issued } from "../../../testing/authority";
import {
  Bytes, ClientHandshake, ServerHandshake, joined, owned, records, send, signerOf, take, type Client, type Server,
} from "../../../testing/core-peer";
const { TLS12, TLS13 } = await import("../tls/record-traffic");
const { exportMaterial } = await import("./key-schedule");

const available = OPENSSL !== undefined;
const made = available ? new Authority() : null;
const issue = (name: string, options: Parameters<Authority["issue"]>[1]) => made!.issue(name, options);
const ec = available ? issue("ec", { extensions: SERVER }) : null!;
const rsa = available ? issue("rsa", { extensions: SERVER, key: "rsa" }) : null!;
const other = available ? issue("other", { extensions: SERVER }) : null!;
const person = available ? issue("person", { extensions: CLIENT }) : null!;
const personRsa = available ? issue("person-rsa", { extensions: CLIENT, key: "rsa" }) : null!;

const ONLY12 = { min: TLS12, max: TLS12 };
const BOTH = { min: TLS12, max: TLS13 };
const ONLY13 = { min: TLS13, max: TLS13 };

interface Setting { certificate?: Issued; client?: typeof BOTH; server?: typeof BOTH; identity?: Issued; ask?: boolean; reject?: boolean; protocols?: string[] }
type Ends = { client: Client; server: Server };
function identityOf(of: Issued): () => { chain: InstanceType<typeof Bytes>[]; key: ReturnType<typeof signerOf> } {
  return () => ({ chain: [owned(of.der)], key: signerOf(of) });
}
/** Runs `attack` on a fresh pair; everything the two ends allocated must be back at the end. */
function between(setting: Setting, attack: (ends: Ends) => void): void {
  const of = setting.certificate ?? ec;
  const certificate = owned(of.der);
  const key = signerOf(of);
  const before = liveAllocations();
  const client = new ClientHandshake("localhost", setting.protocols ?? [], setting.client ?? BOTH);
  if (setting.identity !== undefined) client.identity = identityOf(setting.identity);
  const server = new ServerHandshake(certificate, key, setting.protocols ?? []);
  server.versions = setting.server ?? ONLY12;
  if (setting.ask) server.clientAuth = { reject: setting.reject ?? false, judge: () => "" };
  try { attack({ client, server }); }
  finally { client.close(); server.close(); }
  expect(liveAllocations()).toBe(before);
  certificate.close();
  key.close();
}
function errorOf(run: () => void): string {
  try { run(); } catch (error) { return error instanceof Error ? error.message : String(error); }
  return "accepted";
}
function flipped(bytes: Uint8Array, at: number, bit = 1): Uint8Array {
  const out = Uint8Array.from(bytes);
  out[at]! ^= bit;
  return out;
}
/** The four flights, as each end wrote them. */
function complete({ client, server }: Ends): void {
  send(server, take(client.takeOutput()));
  send(client, take(server.takeOutput()));
  expect(send(server, take(client.takeOutput()))).toBe(true);
  expect(send(client, take(server.takeOutput()))).toBe(true);
}
function bytesOf(value: InstanceType<typeof Bytes>): string { return Buffer.from(take([value])).toString("hex"); }

test.skipIf(!available)("both ends agree, by RSA and by ECDSA, whichever of them is the one held to TLS 1.2", () => {
  for (const certificate of [ec, rsa]) {
    for (const [client, server] of [[BOTH, ONLY12], [ONLY12, BOTH], [ONLY12, ONLY12]] as const) {
      between({ certificate, client, server, protocols: ["h2", "http/1.1"] }, (ends) => {
        complete(ends);
        expect([ends.client.alpn, ends.server.alpn]).toEqual(["h2", "h2"]);
        expect([ends.client.appClient!.version, ends.server.appServer!.version]).toEqual([TLS12, TLS12]);
        const said = owned(new TextEncoder().encode("hello"));
        const wire = ends.client.appClient!.seal(23, said);
        const heard = ends.server.appClient!.open(wire);
        expect([heard.type, bytesOf(heard.content)]).toEqual([23, bytesOf(said)]);
        wire.close();
        const material = [ends.client, ends.server].map((end) => bytesOf(exportMaterial(end.exporterSecret!, "test", null, 40)));
        expect(material[0]).toBe(material[1]);
      });
    }
  }
}, 60_000);

test.skipIf(!available)("the client proves who it is, with either kind of key, or says it has none", () => {
  for (const identity of [person, personRsa]) {
    between({ identity, ask: true, reject: true }, (ends) => {
      complete(ends);
      expect([ends.server.clientAuthenticated, ends.server.clientChain.length]).toEqual([true, 1]);
    });
  }
  between({ ask: true }, (ends) => {
    complete(ends);
    expect([ends.server.clientAuthenticated, ends.server.clientChain.length]).toEqual([false, 0]);
  });
  between({ ask: true, reject: true }, (ends) => {
    send(ends.server, take(ends.client.takeOutput()));
    send(ends.client, take(ends.server.takeOutput()));
    expect(errorOf(() => { send(ends.server, take(ends.client.takeOutput())); })).toBe("TLS13_SERVER_CLIENT_CERT_REQUIRED");
    expect([...take(ends.server.takeOutput())]).toEqual([21, 3, 3, 0, 2, 2, 40]);
  });
  // Someone else's certificate, without its key.
  between({ ask: true, identity: { ...person, key: other.key } }, (ends) => {
    send(ends.server, take(ends.client.takeOutput()));
    send(ends.client, take(ends.server.takeOutput()));
    expect(errorOf(() => { send(ends.server, take(ends.client.takeOutput())); })).toBe("TLS12_SIGNATURE");
  });
}, 60_000);

test.skipIf(!available)("a version neither end takes, and one lowered on the way", () => {
  between({ client: ONLY13 }, (ends) => {
    expect(errorOf(() => { send(ends.server, take(ends.client.takeOutput())); })).toBe("TLS_UNSUPPORTED_PROTOCOL");
    expect([...take(ends.server.takeOutput())]).toEqual([21, 3, 3, 0, 2, 2, 70]);
  });
  between({ client: ONLY12, server: ONLY13 }, (ends) => {
    expect(errorOf(() => { send(ends.server, take(ends.client.takeOutput())); })).toBe("TLS_UNSUPPORTED_PROTOCOL");
  });
  // The attacker takes TLS 1.3 out of the hello: the server marks its random, and the client sees it.
  between({ server: BOTH }, (ends) => {
    const hello = take(ends.client.takeOutput());
    const at = Buffer.from(hello).indexOf(Buffer.from([0, 43, 0, 5, 4, 3, 4, 3, 3]));
    expect(at).toBeGreaterThan(0);
    hello.set([3, 3], at + 5);
    send(ends.server, hello);
    expect(errorOf(() => { send(ends.client, take(ends.server.takeOutput())); })).toBe("TLS12_DOWNGRADE");
  });
  // With the mark taken out too, the server's signature no longer holds: it covers the random.
  between({ server: BOTH }, (ends) => {
    const hello = take(ends.client.takeOutput());
    hello.set([3, 3], Buffer.from(hello).indexOf(Buffer.from([0, 43, 0, 5, 4, 3, 4, 3, 3])) + 5);
    send(ends.server, hello);
    const flight = take(ends.server.takeOutput());
    const mark = Buffer.from(flight).indexOf("DOWNGRD");
    expect(errorOf(() => { send(ends.client, flipped(flight, mark)); })).toBe("TLS12_SIGNATURE");
  });
});

test.skipIf(!available)("each message changed, left out, repeated or out of its place", () => {
  /** What the client says of the server's flight as `change` leaves it: ServerHello, Certificate, ServerKeyExchange, ServerHelloDone. */
  const flight = (change: (parts: Uint8Array[]) => Uint8Array[], setting: Setting = {}) => {
    let error = "";
    between(setting, (ends) => {
      send(ends.server, take(ends.client.takeOutput()));
      const parts = records(take(ends.server.takeOutput()));
      error = errorOf(() => { send(ends.client, joined(change(parts))); });
    });
    return error;
  };
  const last = (bytes: Uint8Array) => flipped(bytes, bytes.length - 1);
  expect(flight((parts) => parts)).toBe("accepted");
  // In one record, and byte by byte in as many.
  const one = (parts: Uint8Array[]) => {
    const content = joined(parts.map((part) => part.slice(5)));
    return Uint8Array.from([22, 3, 3, content.length >> 8, content.length & 255, ...content]);
  };
  expect(flight((parts) => [one(parts)])).toBe("accepted");
  expect(flight((parts) => [...one(parts).slice(5)].map((byte) => Uint8Array.from([22, 3, 3, 0, 1, byte])))).toBe("accepted");
  expect(flight(([hello, certificate, exchange, done]) => [hello!, certificate!, last(exchange!), done!])).toMatch(/^(TLS12_SIGNATURE|EC_SIGNATURE_DER)$/);
  // The server's public value: another point, and one that is none.
  expect(flight(([hello, certificate, exchange, done]) => [hello!, certificate!, flipped(exchange!, 5 + 4 + 4 + 6), done!])).toBe("TLS12_SIGNATURE");
  expect(flight(([hello, certificate, exchange, done]) => [hello!, certificate!, flipped(exchange!, 5 + 4, 2), done!])).toBe("TLS12_CURVE");
  expect(flight(([hello, , exchange, done]) => [hello!, exchange!, done!])).toBe("TLS12_MESSAGE_ORDER");
  expect(flight(([hello, certificate, , done]) => [hello!, certificate!, done!])).toBe("TLS12_MESSAGE_ORDER");
  expect(flight(([hello, certificate, exchange]) => [hello!, certificate!, exchange!, exchange!])).toBe("TLS12_MESSAGE_ORDER");
  expect(flight(([hello, ...rest]) => [hello!, hello!, ...rest])).toBe("TLS12_MESSAGE_ORDER");
  // CVE-2014-0224: the keys switched on before they exist.
  const change = Uint8Array.from([20, 3, 3, 0, 1, 1]);
  expect(flight(([hello, ...rest]) => [hello!, change, ...rest])).toBe("TLS12_MESSAGE_ORDER");
  expect(flight((parts) => [...parts.slice(0, 3), change, parts[3]!])).toBe("TLS12_MESSAGE_ORDER");
  // Application data before the handshake is over.
  expect(flight((parts) => [...parts, Uint8Array.from([23, 3, 3, 0, 1, 65])])).toBe("TLS12_MESSAGE_ORDER");
  // renegotiation_info taken out (its number becomes another's), and extended_master_secret.
  const replaced = (bytes: Uint8Array, from: number[], to: number[]) => {
    const at = Buffer.from(bytes).indexOf(Buffer.from(from));
    expect(at).toBeGreaterThan(0);
    const out = Uint8Array.from(bytes);
    out.set(to, at);
    return out;
  };
  expect(flight(([hello, ...rest]) => [replaced(hello!, [0xff, 1, 0, 1, 0], [0, 11, 0, 1, 0]), ...rest])).toBe("TLS12_EXTENSION_REPEATED");
  expect(flight(([hello, ...rest]) => [replaced(hello!, [0xff, 1, 0, 1, 0], [0, 0, 0, 1, 0]), ...rest])).toBe("TLS12_LEGACY_RENEGOTIATION");
  expect(flight(([hello, ...rest]) => [replaced(hello!, [0xff, 1, 0, 1, 0], [0, 35, 0, 1, 0]), ...rest])).toBe("TLS12_EXTENSION_UNOFFERED");
  // The certificate is of the kind the suite does not sign with.
  expect(flight(([hello, ...rest]) => [replaced(hello!, [0xc0, 0x2b], [0xc0, 0x2f]), ...rest])).toBe("TLS12_SIGNATURE_SCHEME");
  expect(flight(([hello, ...rest]) => [replaced(hello!, [0xc0, 0x2b], [0x00, 0x2f]), ...rest])).toBe("TLS12_CIPHER_SUITE");

  /** What the server says of the client's: ClientKeyExchange, ChangeCipherSpec, Finished. */
  const answer = (change12: (parts: Uint8Array[]) => Uint8Array[], setting: Setting = {}) => {
    let error = "";
    between(setting, (ends) => {
      send(ends.server, take(ends.client.takeOutput()));
      send(ends.client, take(ends.server.takeOutput()));
      const parts = records(take(ends.client.takeOutput()));
      error = errorOf(() => { send(ends.server, joined(change12(parts))); });
    });
    return error;
  };
  expect(answer((parts) => parts)).toBe("accepted");
  expect(answer(([exchange, keys, finished]) => [exchange!, keys!, last(finished!)])).toBe("TLS_BAD_RECORD_MAC");
  expect(answer(([exchange, , finished]) => [exchange!, finished!])).toBe("TLS12_MESSAGE_ORDER");
  expect(answer(([, keys, finished]) => [keys!, finished!])).toBe("TLS12_MESSAGE_ORDER");
  expect(answer(([exchange, keys]) => [exchange!, keys!, keys!])).toMatch(/^TLS(12_RECORD_LENGTH|12_MESSAGE_ORDER|_BAD_RECORD_MAC)$/);
  expect(answer(([exchange, ...rest]) => [flipped(exchange!, 5 + 4 + 3), ...rest])).toBe("TLS_BAD_RECORD_MAC");
  // With a client certificate: its proof left out is no proof.
  expect(answer((parts) => parts, { ask: true, reject: true, identity: person })).toBe("accepted");
  expect(answer(([certificate, exchange, , ...rest]) => [certificate!, exchange!, ...rest], { ask: true, reject: true, identity: person })).toBe("TLS12_MESSAGE_ORDER");
  expect(answer(([certificate, exchange, proof, ...rest]) => [certificate!, exchange!, last(proof!), ...rest], { ask: true, reject: true, identity: person }))
    .toMatch(/^(TLS12_SIGNATURE|EC_SIGNATURE_DER)$/);
}, 120_000);

/** What a handshake over a socket came to, and the first text heard after it. */
interface Outcome { error: string; version: number; heard: string; chain: number }
function drive(socket: Socket, end: Client | Server, ofClient: boolean, say: string): Promise<Outcome> {
  return new Promise((done) => {
    const outcome: Outcome = { error: "", version: 0, heard: "", chain: 0 };
    let pending = new Uint8Array(0);
    let ready = false;
    const finish = (error = "") => { outcome.error = error; socket.destroy(); done(outcome); };
    const flush = () => { const out = take(end.takeOutput()); if (out.length > 0) socket.write(out); };
    const open = () => {
      const from = (ofClient ? end.appServer : end.appClient)!;
      while (pending.length >= 5 && pending.length >= 5 + pending[3]! * 256 + pending[4]!) {
        const length = 5 + pending[3]! * 256 + pending[4]!;
        const wire = owned(pending.slice(0, length));
        pending = pending.slice(length);
        const plaintext = from.open(wire);
        wire.close();
        const content = take([plaintext.content]);
        if (plaintext.type === 23) { outcome.heard += Buffer.from(content).toString(); if (outcome.heard.includes("\n")) finish(); }
      }
    };
    socket.on("data", (data) => {
      try {
        if (ready) { pending = joined([pending, data]); open(); return; }
        ready = send(end, data);
        flush();
        if (!ready) return;
        outcome.version = end.appClient!.version;
        outcome.chain = "clientChain" in end ? end.clientChain.length : end.chain.der.length;
        const to = (ofClient ? end.appClient : end.appServer)!;
        const text = owned(new TextEncoder().encode(say));
        socket.write(take([to.seal(23, text)]));
        text.close();
        pending = take([end.residual!]);
        end.residual = null;
        open();
      } catch (error) { flush(); finish(error instanceof Error ? error.message : String(error)); }
    });
    socket.on("error", () => { finish("socket"); });
    socket.on("close", () => { finish(outcome.error === "" && !ready ? "closed" : outcome.error); });
    flush();
  });
}
async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((ready) => { server.listen(0, "127.0.0.1", () => { ready(); }); });
  const { port } = server.address() as AddressInfo;
  await new Promise((closed) => { server.close(closed); });
  return port;
}
function said(child: ChildProcess, text: string): Promise<void> {
  return new Promise((ready) => { child.stdout!.on("data", (data: Buffer) => { if (data.toString().includes(text)) ready(); }); });
}

/** OpenSSL answers each line reversed. */
async function toOpenssl(of: Issued, options: string[], versions: typeof BOTH, identity: Issued | null = null): Promise<Outcome> {
  const port = await freePort();
  const child = spawn(OPENSSL!, ["s_server", "-accept", `127.0.0.1:${port}`, "-cert", of.certificateFile, "-key", of.keyFile, "-rev", "-naccept", "1", ...options],
    { stdio: ["ignore", "pipe", "ignore"] });
  try {
    await said(child, "ACCEPT");
    const client = new ClientHandshake("localhost", [], versions);
    if (identity !== null) client.identity = identityOf(identity);
    try { return await drive(connect(port, "127.0.0.1"), client, true, "olleh\n"); } finally { client.close(); }
  } finally { child.kill(); }
}
test.skipIf(!available)("a client of ours and OpenSSL's server", async () => {
  const good = (version: number) => ({ error: "", version, heard: "hello\n", chain: 1 });
  const results = await Promise.all([
    toOpenssl(ec, ["-tls1_2"], BOTH),
    toOpenssl(rsa, ["-tls1_2"], BOTH),
    toOpenssl(rsa, ["-tls1_2", "-sigalgs", "RSA+SHA256"], ONLY12),
    toOpenssl(ec, ["-tls1_2", "-groups", "P-256"], BOTH),
    toOpenssl(ec, ["-tls1_2", "-no_ems"], BOTH),
    toOpenssl(ec, ["-tls1_2", "-Verify", "1", "-verify_quiet"], BOTH, person),
    toOpenssl(rsa, ["-tls1_2", "-Verify", "1", "-verify_quiet"], BOTH, personRsa),
    // It asks for another hello: P-256 and nothing else.
    toOpenssl(ec, ["-tls1_3", "-groups", "P-256", "-ciphersuites", "TLS_AES_128_GCM_SHA256"], BOTH),
    toOpenssl(ec, ["-ciphersuites", "TLS_AES_128_GCM_SHA256"], BOTH),
  ]);
  expect(results).toEqual([TLS12, TLS12, TLS12, TLS12, TLS12, TLS12, TLS12, TLS13, TLS13].map(good));
  const refused = await Promise.all([
    toOpenssl(ec, ["-tls1_2"], ONLY13),
    toOpenssl(rsa, ["-tls1_2", "-cipher", "AES128-GCM-SHA256"], BOTH),
    toOpenssl(rsa, ["-tls1_2", "-cipher", "ECDHE-RSA-AES128-SHA256"], BOTH),
  ]);
  expect(refused.map((one) => one.error)).toEqual(["TLS13_ALERT_70", "TLS13_ALERT_40", "TLS13_ALERT_40"]);
}, 60_000);

/** OpenSSL's client says one line, and hears one. */
async function fromOpenssl(of: Issued, options: string[], versions: typeof BOTH, ask = false): Promise<Outcome & { output: string }> {
  const certificate = owned(of.der);
  const key = signerOf(of);
  const listener = createServer();
  await new Promise<void>((ready) => { listener.listen(0, "127.0.0.1", () => { ready(); }); });
  const { port } = listener.address() as AddressInfo;
  const child = spawn(OPENSSL!, ["s_client", "-connect", `127.0.0.1:${port}`, "-ign_eof", ...options], { stdio: ["pipe", "pipe", "pipe"] });
  let output = "";
  child.stdout.on("data", (data: Buffer) => { output += data.toString(); });
  child.stderr.on("data", (data: Buffer) => { output += data.toString(); });
  const ended = new Promise((closed) => { child.on("close", closed); });
  child.stdin.on("error", () => {});
  child.stdin.write("hello\n");
  try {
    const socket = await new Promise<Socket>((arrived) => { listener.on("connection", arrived); });
    const server = new ServerHandshake(certificate, key, []);
    server.versions = versions;
    if (ask) server.clientAuth = { reject: true, judge: () => "" };
    let outcome: Outcome;
    try { outcome = await drive(socket, server, false, "welcome\n"); } finally { server.close(); }
    child.stdin.end();
    await ended;
    return { ...outcome, output };
  } finally { child.kill(); listener.close(); certificate.close(); key.close(); }
}
test.skipIf(!available)("a server of ours and OpenSSL's client", async () => {
  const proof = (of: Issued) => ["-cert", of.certificateFile, "-key", of.keyFile];
  const results = await Promise.all([
    fromOpenssl(ec, ["-tls1_2"], BOTH),
    fromOpenssl(rsa, ["-tls1_2"], BOTH),
    fromOpenssl(rsa, ["-tls1_2", "-sigalgs", "RSA+SHA256"], BOTH),
    fromOpenssl(ec, ["-tls1_2", "-groups", "P-256"], BOTH),
    fromOpenssl(ec, ["-tls1_2", "-no_ems"], BOTH),
    fromOpenssl(ec, [], ONLY12),
    fromOpenssl(ec, ["-tls1_2", ...proof(person)], BOTH, true),
    fromOpenssl(ec, ["-tls1_2", ...proof(personRsa)], BOTH, true),
    fromOpenssl(ec, ["-groups", "P-256"], BOTH),
  ]);
  expect(results.map(({ error, version, heard }) => ({ error, version, heard }))).toEqual(
    [TLS12, TLS12, TLS12, TLS12, TLS12, TLS12, TLS12, TLS12, TLS13].map((version) => ({ error: "", version, heard: "hello\n" })));
  for (const { output } of results) expect(output).toContain("welcome");
  expect(results.slice(6, 8).map((one) => one.chain)).toEqual([1, 1]);
  const refused = await Promise.all([
    fromOpenssl(ec, ["-tls1_2"], ONLY13),
    fromOpenssl(ec, ["-tls1_1", "-cipher", "DEFAULT:@SECLEVEL=0"], BOTH),
    fromOpenssl(ec, ["-tls1_2", "-fallback_scsv"], BOTH),
    fromOpenssl(rsa, ["-tls1_2", "-cipher", "AES128-GCM-SHA256"], BOTH),
    fromOpenssl(ec, ["-tls1_2"], BOTH, true),
  ]);
  expect(refused.map((one) => one.error)).toEqual(["TLS_UNSUPPORTED_PROTOCOL", "TLS_UNSUPPORTED_PROTOCOL", "TLS_INAPPROPRIATE_FALLBACK", "TLS_NO_SHARED_CIPHER",
    "TLS13_SERVER_CLIENT_CERT_REQUIRED"]);
  expect(refused.map((one) => /alert ([a-z ]+)/.exec(one.output)?.[1]?.trim())).toEqual(
    ["protocol version", "protocol version", "inappropriate fallback", "handshake failure", "handshake failure"]);
}, 60_000);
