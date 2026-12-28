/**
 * What someone between the two ends, or a dishonest end, can do to a TLS 1.3 handshake. OpenSSL cannot be asked to misbehave this way, so
 * the attacker is built from the core's own pieces. In every case the honest end must refuse, and give back all it holds.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { liveAllocations } from "../../../testing/native-modules";
import { Authority, OPENSSL, SERVER, type Issued } from "../../../testing/authority";
import { ClientHandshake, ServerHandshake, joined, owned, records, send, signerOf, take, type Client, type OwnedBytes, type Server } from "../../../testing/core-peer";
const { sha256 } = await import("../tls/crypto");
const { certificateVerifyInput } = await import("./certificate");
const { finishedData } = await import("./finished");
const { trafficFromSecret } = await import("./traffic-factory");
const { encryptedExtensions, serverCertificate, serverCertificateVerify } = await import("./server-handshake");

const available = OPENSSL !== undefined;
let honest: Issued;
let other: Issued;
let before = 0;
beforeAll(() => {
  if (!available) return;
  const made = new Authority();
  honest = made.issue("honest", { extensions: SERVER });
  other = made.issue("other", { extensions: SERVER });
});

type Ends = { client: Client; server: Server };
/** Runs `attack` on a fresh pair; everything the two ends allocated must be back at the end. */
function between(attack: (ends: Ends) => void, keyOf: Issued = honest): void {
  const certificate = owned(honest.der);
  const key = signerOf(keyOf);
  before = liveAllocations();
  const client = new ClientHandshake("localhost", []);
  const server = new ServerHandshake(certificate, key, []);
  try { attack({ client, server }); }
  finally { client.close(); server.close(); }
  expect(liveAllocations()).toBe(before);
  certificate.close();
  key.close();
}
function flightOf({ client, server }: Ends): Uint8Array {
  send(server, take(client.takeOutput()));
  return take(server.takeOutput());
}
function flipped(bytes: Uint8Array, at: number, bit = 1): Uint8Array {
  const out = Uint8Array.from(bytes);
  out[at]! ^= bit;
  return out;
}
function errorOf(run: () => void): string {
  try { run(); } catch (error) { return error instanceof Error ? error.message : String(error); }
  return "accepted";
}

test.skipIf(!available)("an untouched handshake completes and keeps nothing", () => {
  between((ends) => {
    expect(send(ends.client, flightOf(ends))).toBe(true);
    expect(send(ends.server, take(ends.client.takeOutput()))).toBe(true);
  });
});

test.skipIf(!available)("an abandoned handshake keeps nothing, at any point", () => {
  between(({ client }) => { take(client.takeOutput()); });
  between((ends) => { flightOf(ends); });
  between((ends) => { const all = records(flightOf(ends)); for (const one of all.slice(0, 4)) send(ends.client, one); });
});

test.skipIf(!available)("a server without the certificate's key", () => {
  between((ends) => {
    expect(errorOf(() => { send(ends.client, flightOf(ends)); })).toBe("TLS13_CLIENT_CERT_VERIFY_SIGNATURE");
  }, other);
});

test.skipIf(!available)("one bit changed anywhere in what the server says", () => {
  let length = 0;
  between((ends) => { length = flightOf(ends).length; });
  for (let at = 0; at < length + 40; at += 23) {
    between((ends) => {
      const flight = flightOf(ends);
      // Signature lengths vary: the last positions are the Finished of this very flight.
      const position = at < length ? Math.min(at, flight.length - 1) : flight.length - 1 - (at - length);
      const heard = errorOf(() => {
        if (send(ends.client, flipped(flight, position))) throw new Error(`the client took byte ${position} changed`);
        // Nothing decided (a longer record announced, a middlebox record ignored): the server must not take the client's end either.
        if (send(ends.server, take(ends.client.takeOutput()))) throw new Error(`the server went on after byte ${position}`);
      });
      expect(heard).not.toContain("the client took");
      expect(heard).not.toContain("the server went on");
    });
  }
}, 60_000);

test.skipIf(!available)("one bit changed in what the client says", () => {
  between((ends) => {
    const hello = take(ends.client.takeOutput());
    // The random: the server answers, but the two ends no longer agree on what was said.
    send(ends.server, flipped(hello, 20));
    expect(errorOf(() => { send(ends.client, take(ends.server.takeOutput())); })).toBe("TLS_BAD_RECORD_MAC");
  });
});

test.skipIf(!available)("the client's Finished changed", () => {
  between((ends) => {
    send(ends.client, flightOf(ends));
    const finished = take(ends.client.takeOutput());
    expect(errorOf(() => { send(ends.server, flipped(finished, finished.length - 1)); })).not.toBe("accepted");
    expect(ends.server.done).toBe(false);
  });
});

test.skipIf(!available)("records dropped, repeated or out of order", () => {
  const count = 6;
  for (let at = 2; at < count; at++) {
    between((ends) => {
      const all = records(flightOf(ends));
      expect(all.length).toBe(count);
      expect(errorOf(() => { if (!send(ends.client, joined(all.filter((_, index) => index !== at)))) throw new Error("waiting"); })).not.toBe("accepted");
    });
    // Twice the middlebox record (the second of the flight) is allowed: it says nothing.
    if (at > 2) between((ends) => {
      const all = records(flightOf(ends));
      expect(errorOf(() => { if (!send(ends.client, joined([...all.slice(0, at), ...all.slice(at - 1)]))) throw new Error("waiting"); })).not.toBe("accepted");
    });
  }
});

/** A server that holds the session's keys and says what it likes: `messages` get the running transcript. */
function forged(ends: Ends, messages: ((transcript: OwnedBytes, secret: OwnedBytes) => OwnedBytes)[]): Uint8Array {
  let secret: OwnedBytes | null = null;
  ends.server.keylog = (label: string, _random: string, value: OwnedBytes) => {
    if (label === "SERVER_HANDSHAKE_TRAFFIC_SECRET") secret = owned(Uint8Array.from({ length: value.length }, (_, i) => value.at(i)));
  };
  const hello = take(ends.client.takeOutput());
  send(ends.server, hello);
  const serverHello = records(take(ends.server.takeOutput()))[0]!;
  if (secret === null) throw new Error("no secret");
  const traffic = trafficFromSecret(secret);
  const transcript = owned(joined([hello.slice(5), serverHello.slice(5)]));
  const out = [serverHello];
  try {
    for (const make of messages) {
      const message = make(transcript, secret);
      out.push(take([traffic.seal(22, message)]));
      transcript.append(message);
      message.close();
    }
  } finally { traffic.close(); transcript.close(); (secret as OwnedBytes).close(); }
  return joined(out);
}
const extensions = (): OwnedBytes => encryptedExtensions("", false);
const finished = (transcript: OwnedBytes, secret: OwnedBytes): OwnedBytes => {
  const data = finishedData(secret, transcript);
  const message = owned(Uint8Array.from([20, 0, 0, 32]));
  message.append(data);
  data.close();
  return message;
};
/** The proof a real server gives, followed in the same record by one more message (the honest key is the test's own). */
const proof = (transcript: OwnedBytes): OwnedBytes => {
  const key = signerOf(honest);
  const digest = sha256(transcript);
  const signed = certificateVerifyInput(digest, "server");
  const signature = key.sign(signed);
  try { return serverCertificateVerify(signature, 0x0403); }
  finally { key.close(); digest.close(); signed.close(); signature.close(); }
};
const finishedAndMore = (transcript: OwnedBytes, secret: OwnedBytes): OwnedBytes => {
  const message = finished(transcript, secret);
  for (const byte of [8, 0, 0, 2, 0, 0]) message.push(byte);
  return message;
};
const certificate = (): OwnedBytes => {
  const der = owned(honest.der);
  try { return serverCertificate(der, []); } finally { der.close(); }
};
const noProof = (): OwnedBytes => {
  const signature = owned(new Uint8Array(70));
  try { return serverCertificateVerify(signature, 0x0403); } finally { signature.close(); }
};

test.skipIf(!available)("a server that skips proving who it is", () => {
  const attempts = [
    { said: [extensions, finished], error: "TLS13_CERTIFICATE_LENGTH" },
    { said: [extensions, certificate, finished], error: "TLS13_CERTIFICATE_VERIFY_LENGTH" },
    { said: [extensions, certificate, noProof, finished], error: "TLS13_CLIENT_CERT_VERIFY_SIGNATURE" },
    { said: [extensions, certificate, proof, finished], error: "accepted" },
    { said: [extensions, certificate, proof, finishedAndMore], error: "TLS13_CLIENT_FINISHED_TRAILING" },
    { said: [certificate], error: "TLS13_ENCRYPTED_EXTENSIONS_TYPE" },
    { said: [extensions, certificate, certificate], error: "TLS13_CERTIFICATE_VERIFY_LENGTH" },
  ];
  for (const { said, error } of attempts) {
    between((ends) => { expect(errorOf(() => { send(ends.client, forged(ends, said)); })).toBe(error); });
  }
});

/** A ServerHello as the attacker writes it. */
function serverHello(sessionId: Uint8Array, change: { version?: number; suite?: number; extensions?: number[]; random?: number[] }): Uint8Array {
  const share = [0, 51, 0, 36, 0, 29, 0, 32, ...new Array<number>(32).fill(9)];
  const listed = change.extensions ?? [0, 43, 0, 2, 3, 4, ...share];
  const suite = change.suite ?? 0x1301;
  const body = [change.version ?? 3, 3, ...(change.random ?? new Array<number>(32).fill(7)), sessionId.length, ...sessionId, suite >> 8, suite & 255, 0,
    listed.length >> 8, listed.length & 255, ...listed];
  const message = [2, 0, body.length >> 8, body.length & 255, ...body];
  return Uint8Array.from([22, 3, 3, message.length >> 8, message.length & 255, ...message]);
}
test.skipIf(!available)("a ServerHello that lowers what was agreed", () => {
  const share = (value: number) => [0, 51, 0, 36, 0, 29, 0, 32, ...new Array<number>(32).fill(value)];
  const version = [0, 43, 0, 2, 3, 4];
  const attempts: { change: Parameters<typeof serverHello>[1]; error: RegExp }[] = [
    // Without supported_versions it is a TLS 1.2 one, and the id sent names no session it could resume.
    { change: { extensions: share(9) }, error: /^TLS12_SESSION_ID$/ },
    { change: { extensions: [0, 43, 0, 2, 3, 3, ...share(9)] }, error: /^TLS12_SESSION_ID$/ },
    { change: { extensions: [0, 43, 0, 2, 3, 1, ...share(9)] }, error: /^TLS_UNSUPPORTED_PROTOCOL$/ },
    { change: { suite: 0x1302 }, error: /^TLS13_CIPHER_SUITE$/ },
    { change: { suite: 0x0000 }, error: /^TLS13_CIPHER_SUITE$/ },
    { change: { extensions: version }, error: /^TLS13_SERVER_HELLO_INCOMPLETE$/ },
    // A point of small order: the shared secret would be zero, known to anyone.
    { change: { extensions: [...version, ...share(0)] }, error: /^TLS_X25519_LOW_ORDER$/ },
  ];
  for (const { change, error } of attempts) {
    between((ends) => {
      const hello = take(ends.client.takeOutput());
      const sessionId = hello.slice(44, 44 + 32);
      expect(errorOf(() => { send(ends.client, serverHello(sessionId, change)); })).toMatch(error);
    });
  }
});
afterAll(() => { expect(before).toBeGreaterThanOrEqual(0); });
