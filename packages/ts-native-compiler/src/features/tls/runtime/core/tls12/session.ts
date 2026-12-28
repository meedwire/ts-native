/** What both ends of a TLS 1.2 handshake keep: the transcript, the secrets, and the moment each direction starts to be protected. */
import "native:string";
import { Bytes } from "../bytes";
import { constantTimeEqual, copyBytes, wipe } from "../tls/crypto";
import type { EphemeralKey } from "../tls/ecdhe";
import { HandshakeInput } from "../tls13/handshake-input";
import { keylogHex, type Tls13Keylog } from "../tls13/key-schedule";
import { checkAlert } from "../tls13/record-header";
import { exporterOf, finishedMessage, masterSecret, trafficKeys } from "./key-schedule";
import { changeCipherSpec, plaintextAlert, plaintextRecords } from "./messages";
import type { Tls12Traffic } from "./records";

const TRANSCRIPT_LIMIT = 65536;

/** The alert each failure is answered with; handshake_failure for the rest. */
export function alertFor(reason: string): number {
  if (reason === "TLS12_MESSAGE_ORDER") return 10;
  if (reason === "TLS_BAD_RECORD_MAC" || reason === "TLS12_RECORD_LENGTH") return 20;
  if (reason.startsWith("X509_")) return 42;
  if (reason === "TLS12_DECODE") return 50;
  if (reason === "TLS12_SIGNATURE" || reason === "TLS12_FINISHED") return 51;
  if (reason === "TLS12_EXTENSION_UNOFFERED") return 110;
  if (reason === "TLS12_LEGACY_RENEGOTIATION") return 40;
  if (reason.startsWith("TLS12_") || reason.startsWith("EC_") || reason.startsWith("TLS_X25519")) return 47;
  return 40;
}

export class Session12 {
  /** The records to send, in order. */
  output: Bytes[];
  readonly clientRandom: Bytes;
  readonly serverRandom: Bytes;
  readonly transcript: Bytes;
  keylog: Tls13Keylog | null;
  private readonly client: boolean;
  private readonly input: HandshakeInput;
  private master: Bytes | null;
  /** The keys agreed; each direction uses its own only after its ChangeCipherSpec. */
  private clientTraffic: Tls12Traffic | null;
  private serverTraffic: Tls12Traffic | null;
  private reading: boolean;
  private writing: boolean;

  /** The randoms and the transcript so far become this session's. */
  constructor(client: boolean, clientRandom: Bytes, serverRandom: Bytes, transcript: Bytes) {
    this.client = client;
    this.clientRandom = clientRandom;
    this.serverRandom = serverRandom;
    this.transcript = transcript;
    this.output = [];
    this.keylog = null;
    this.input = new HandshakeInput();
    this.master = null;
    this.clientTraffic = null;
    this.serverTraffic = null;
    this.reading = false;
    this.writing = false;
  }

  /** Makes a message (borrowed) part of the transcript. */
  note(message: Bytes): void {
    if (this.transcript.length + message.length > TRANSCRIPT_LIMIT) throw new Error("TLS12_TRANSCRIPT_LIMIT");
    this.transcript.append(message);
  }

  /** Sends a message (released), and makes it part of the transcript. */
  send(message: Bytes): void {
    try {
      this.note(message);
      plaintextRecords(message, this.output);
    } finally { message.close(); }
  }

  /** Both randoms, then `parameters` (borrowed): what the server signs. */
  signedExchange(parameters: Bytes): Bytes {
    const out = copyBytes(this.clientRandom);
    out.append(this.serverRandom);
    out.append(parameters);
    return out;
  }

  /** The secrets from the two halves of the exchange, once the ClientKeyExchange is in the transcript. */
  agree(own: EphemeralKey, peer: Bytes, extended: boolean): void {
    const premaster = own.agree(peer);
    try { this.master = masterSecret(premaster, this.clientRandom, this.serverRandom, extended ? this.transcript : null); }
    finally { wipe(premaster); }
    if (this.keylog !== null) this.keylog("CLIENT_RANDOM", keylogHex(this.clientRandom), this.master);
    const keys = trafficKeys(this.master, this.clientRandom, this.serverRandom);
    this.clientTraffic = keys.client;
    this.serverTraffic = keys.server;
  }

  private finished(ofClient: boolean): Bytes {
    if (this.master === null) throw new Error("TLS12_MESSAGE_ORDER");
    return finishedMessage(this.master, ofClient ? "client finished" : "server finished", this.transcript);
  }

  /** ChangeCipherSpec, then this end's Finished under the new keys. */
  sendFinished(): void {
    const traffic = this.client ? this.clientTraffic : this.serverTraffic;
    const message = this.finished(this.client);
    try {
      if (traffic === null) throw new Error("TLS12_MESSAGE_ORDER");
      this.output.push(changeCipherSpec());
      this.writing = true;
      this.output.push(traffic.seal(22, message));
      this.note(message);
    } finally { wipe(message); }
  }

  /** The peer's Finished (borrowed) covers the transcript as this end saw it; it joins the transcript. */
  checkFinished(message: Bytes): void {
    if (message.at(0) !== 20) throw new Error("TLS12_MESSAGE_ORDER");
    const expected = this.finished(!this.client);
    try { if (!constantTimeEqual(expected, message)) throw new Error("TLS12_FINISHED"); }
    finally { wipe(expected); }
    // Application data may follow in another record, never another message.
    if (this.input.buffered.length > 0) throw new Error("TLS12_MESSAGE_ORDER");
    this.note(message);
  }

  /**
   * One record (borrowed); each message it completes goes to `take`. `keysExpected`: the peer's ChangeCipherSpec is what comes next.
   * Anywhere else it is refused, or keys an attacker knows would be used (CVE-2014-0224). True when the record was that ChangeCipherSpec.
   */
  record(wire: Bytes, keysExpected: boolean, take: (message: Bytes) => void): boolean {
    const traffic = this.client ? this.serverTraffic : this.clientTraffic;
    const plaintext = this.reading && traffic !== null ? traffic.open(wire) : { type: wire.at(0), content: copyBytes(wire, 5) };
    try {
      const content = plaintext.content;
      if (plaintext.type === 21) { checkAlert(content, 0, content.length); return false; }
      if (plaintext.type === 20 && keysExpected && !this.reading && traffic !== null && this.input.buffered.length === 0 &&
        content.length === 1 && content.at(0) === 1) {
        this.reading = true;
        return true;
      }
      if (plaintext.type !== 22 || keysExpected) throw new Error("TLS12_MESSAGE_ORDER");
      this.take(content, take);
      return false;
    } finally { wipe(plaintext.content); }
  }

  /** Handshake bytes (borrowed), and each message they complete to `take`. */
  take(content: Bytes, take: (message: Bytes) => void): void {
    this.input.feed(content);
    let message = this.input.next();
    while (message !== null) {
      try {
        // A HelloRequest asks a client that is already in a handshake for one: passed over, and never in the transcript.
        if (!this.client || message.at(0) !== 0 || message.length !== 4) take(message);
      } finally { message.close(); }
      message = this.input.next();
    }
  }

  /** The alert `failure` is answered with, protected when this end already protects what it sends. */
  alert(failure: string): void {
    // The peer's own alert, or a record that only a broken connection brings, gets no answer.
    if (failure.startsWith("TLS13_ALERT_")) return;
    const description = alertFor(failure);
    const traffic = this.client ? this.clientTraffic : this.serverTraffic;
    if (!this.writing || traffic === null) { this.output.push(plaintextAlert(description)); return; }
    const content = new Bytes(2);
    content.push(2); content.push(description);
    try { this.output.push(traffic.seal(21, content)); } finally { content.close(); }
  }

  /** The keys and the exporter of a finished handshake; they are the caller's. */
  transfer(): { client: Tls12Traffic; server: Tls12Traffic; exporter: Bytes } {
    const client = this.clientTraffic; const server = this.serverTraffic;
    if (this.master === null || client === null || server === null) throw new Error("TLS12_MESSAGE_ORDER");
    const exporter = exporterOf(this.master, this.clientRandom, this.serverRandom);
    this.clientTraffic = null;
    this.serverTraffic = null;
    return { client, server, exporter };
  }

  close(): void {
    for (const record of this.output) record.close();
    this.output = [];
    this.clientRandom.close();
    this.serverRandom.close();
    this.transcript.close();
    this.input.close();
    if (this.master !== null) { wipe(this.master); this.master = null; }
    if (this.clientTraffic !== null) { this.clientTraffic.close(); this.clientTraffic = null; }
    if (this.serverTraffic !== null) { this.serverTraffic.close(); this.serverTraffic = null; }
  }
}
