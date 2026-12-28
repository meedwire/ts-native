/**
 * Event-driven TLS client handshake, without I/O: the ClientHello is ready
 * at construction, feed() takes the server's bytes as they arrive and
 * takeOutput() hands back what to send. Certificate trust is reported, not
 * enforced (the caller decides, as Node's rejectUnauthorized does), while the
 * server's signature and Finished MAC always must hold.
 *
 * One ClientHello offers the versions allowed. The messages of TLS 1.3 are
 * read here; a server that chooses TLS 1.2 is handed to ClientHandshake12.
 */
import { Bytes } from "../bytes";
import { closeIdentity, listOffers, type ClientIdentity } from "../tls/signer";
import { randomBytes } from "../random";
import { copyBytes, sha256, wipe, zeroBytes } from "../tls/crypto";
import { EphemeralKey, GROUP_X25519 } from "../tls/ecdhe";
import { TLS12, TLS13, type RecordTraffic, type VersionRange } from "../tls/record-traffic";
import { handshakeAlgorithm, signatureHolds } from "../tls/signature";
import { parseX509Certificate } from "../tls/x509";
import { ClientHandshake12 } from "../tls12/client";
import { plaintextAlert, serverHelloVersion } from "../tls12/messages";
import { alertFor } from "../tls12/session";
import { certificateVerifyInput, emptyCertificate, parseServerCertificate, parseServerCertificateVerify } from "./certificate";
import { negotiatedAlpn } from "./encrypted-extensions";
import { finishedData, verifyFinished } from "./finished";
import { HandshakeInput } from "./handshake-input";
import { clientHello, isHelloRetry, parseHelloRetry, parseServerHello } from "./hello";
import { deriveSecret, hkdfExtract, keylogHex } from "./key-schedule";
import type { Tls13Keylog } from "./key-schedule";
import { checkAlert, checkRecordHeader } from "./record-header";
import { Tls13Traffic, TLS13_CIPHERTEXT_LIMIT, TLS13_PLAINTEXT_LIMIT } from "./records";
import { applicationTrafficFromSecret, trafficFromSecret } from "./traffic-factory";
import { serverCertificate, serverCertificateVerify } from "./server-handshake";

const CLIENT_MAX_RECORD_BUFFER = TLS13_CIPHERTEXT_LIMIT + 5 + 16384;
const CLIENT_MAX_TRANSCRIPT = 65536;

/** The server's certificate chain as presented (DER, leaf first), for the caller's trust decision. */
export class PresentedChain {
  der: Bytes[];
  constructor() {
    this.der = [];
  }
  close(): void {
    for (let i = 0; i < this.der.length; i++) this.der[i].close();
    this.der = [];
  }
}

/** The signature_algorithms of a CertificateRequest body with an empty context (RFC 8446 section 4.3.2). */
function requestSignatures(message: Bytes): number[] {
  if (message.length < 4 + 1 + 2 || message.at(4) !== 0) throw new Error("TLS13_CLIENT_CERTIFICATE_REQUEST");
  const listLength = message.at(5) * 256 + message.at(6);
  if (7 + listLength !== message.length) throw new Error("TLS13_CLIENT_CERTIFICATE_REQUEST");
  let offset = 7;
  const accepted: number[] = [];
  while (offset < message.length) {
    if (offset + 4 > message.length) throw new Error("TLS13_CLIENT_CERTIFICATE_REQUEST");
    const kind = message.at(offset) * 256 + message.at(offset + 1);
    const size = message.at(offset + 2) * 256 + message.at(offset + 3);
    offset += 4;
    if (offset + size > message.length) throw new Error("TLS13_CLIENT_CERTIFICATE_REQUEST");
    if (kind === 13) {
      if (size < 2 || size % 2 !== 0 || message.at(offset) * 256 + message.at(offset + 1) !== size - 2) {
        throw new Error("TLS13_CLIENT_CERTIFICATE_REQUEST");
      }
      for (let i = offset + 2; i < offset + size; i += 2) accepted.push(message.at(i) * 256 + message.at(i + 1));
    }
    offset += size;
  }
  return accepted;
}

export class ClientHandshake {
  serverName: string;
  protocols: string[];
  done: boolean;
  /** Negotiated ALPN protocol, "" when none. */
  alpn: string;
  chain: PresentedChain;
  /** The cipher suite and the key exchange's group, once done. */
  suite: number;
  group: number;
  appClient: RecordTraffic | null;
  appServer: RecordTraffic | null;
  /** Once done, what exportKeyingMaterial derives from: exporter_master_secret, or TLS 1.2's exporterOf. */
  exporterSecret: Bytes | null;
  /** Ciphertext that followed the server's Finished (application records). */
  residual: Bytes | null;
  /** Each secret as OpenSSL logs it for a client (Node's 'keylog'), or null. */
  keylog: Tls13Keylog | null;
  /**
   * Called once when the server sends a CertificateRequest: the identity to answer with, or null for an empty
   * Certificate (no certificate configured). It may throw (e.g. a key this engine cannot sign with); that fails the handshake.
   */
  identity: (() => ClientIdentity | null) | null;
  private certificateRequested: boolean;
  /** The signature_algorithms the CertificateRequest listed: the identity's scheme must be among them. */
  private requestSignatures: number[];
  private output: Bytes[];
  /** client_application_traffic_secret_0, kept until it is logged after the client handshake secret. */
  private pendingClientTraffic: Bytes | null;
  private sessionId: Bytes;
  private readonly versions: VersionRange;
  private own: EphemeralKey;
  /** Sent again, with another share, after a HelloRetryRequest. */
  private hello: Bytes;
  private retried: boolean;
  /** The handshake, once the server chose TLS 1.2. */
  private twelve: ClientHandshake12 | null;
  private transcript: Bytes;
  private received: Bytes;
  private handshakeInput: HandshakeInput;
  private traffic: Tls13Traffic | null;
  private serverSecret: Bytes | null;
  private clientSecret: Bytes | null;
  private handshakeSecret: Bytes | null;
  private leafSpki: Bytes | null;
  private leafKeyType: string;
  private stage: number;
  /** No record has been read yet (OpenSSL names an HTTP reply on the first one). */
  private firstRecord: boolean;

  constructor(serverName: string, protocols: string[], versions: VersionRange = { min: TLS12, max: TLS13 }) {
    this.versions = versions;
    this.suite = 0x1301;
    this.group = 0;
    this.retried = false;
    this.twelve = null;
    this.serverName = serverName;
    this.protocols = protocols;
    this.done = false;
    this.firstRecord = true;
    this.alpn = "";
    this.chain = new PresentedChain();
    this.appClient = null;
    this.appServer = null;
    this.exporterSecret = null;
    this.residual = null;
    this.keylog = null;
    this.identity = null;
    this.certificateRequested = false;
    this.requestSignatures = [];
    this.pendingClientTraffic = null;
    this.output = [];
    this.traffic = null;
    this.serverSecret = null;
    this.clientSecret = null;
    this.handshakeSecret = null;
    this.leafSpki = null;
    this.leafKeyType = "";
    this.stage = 0;
    const random = randomBytes(32);
    // An invented session id makes a TLS 1.3 handshake look like a resumed one to what stands between (RFC 8446 appendix D.4).
    this.sessionId = randomBytes(versions.max >= TLS13 ? 32 : 0);
    this.own = new EphemeralKey(GROUP_X25519);
    try {
      this.hello = clientHello(random, this.sessionId, this.own.share, serverName, protocols, versions);
    } finally { wipe(random); }
    this.transcript = copyBytes(this.hello, 0, -1, "erase");
    this.received = new Bytes(8192);
    this.handshakeInput = new HandshakeInput();
    this.sendHello();
  }

  private sendHello(): void {
    const wire = new Bytes(this.hello.length + 5);
    wire.push(22); wire.push(3); wire.push(3);
    wire.push((this.hello.length >>> 8) & 255); wire.push(this.hello.length & 255);
    wire.append(this.hello);
    this.output.push(wire);
  }

  /** The records to send, in order; the caller owns them. */
  takeOutput(): Bytes[] {
    const out = this.output;
    this.output = [];
    return out;
  }

  /** Feeds the server's bytes (borrowed). True once the handshake is complete. */
  feed(data: Bytes): boolean {
    if (this.done) throw new Error("TLS13_CLIENT_HANDSHAKE_DONE");
    // The limit is on what stays buffered: the server's flight may arrive in one
    // read with application data after its Finished (the residual).
    this.received.append(data);
    let offset = 0;
    while (this.received.length - offset >= 5) {
      checkRecordHeader(this.received, offset, this.traffic !== null || this.twelve !== null, this.firstRecord);
      const recordType = this.received.at(offset);
      const recordLength = this.received.at(offset + 3) * 256 + this.received.at(offset + 4);
      if (this.received.length - offset < recordLength + 5) break;
      this.firstRecord = false;
      this.record(recordType, offset, recordLength);
      offset += recordLength + 5;
      if (this.stage === 4) {
        this.residual = copyBytes(this.received, offset);
        this.done = true;
        this.received.close();
        return true;
      }
    }
    if (this.received.length - offset > CLIENT_MAX_RECORD_BUFFER) throw new Error("TLS13_CLIENT_RECORD_LIMIT");
    const rest = copyBytes(this.received, offset);
    this.received.close();
    this.received = rest;
    return false;
  }

  private record(recordType: number, offset: number, recordLength: number): void {
    if (this.twelve !== null) {
      const wire = copyBytes(this.received, offset, recordLength + 5);
      try { this.advance12(this.twelve, (twelve) => { twelve.record(wire); }); } finally { wire.close(); }
      return;
    }
    if (this.traffic === null) {
      // OpenSSL: an alert is the server's error; application data is ssl3_read_bytes' unexpected message.
      if (recordType === 21) { checkAlert(this.received, offset + 5, recordLength); return; }
      if (recordType === 23) throw new Error("TLS13_RECORD_UNEXPECTED");
      // A server that asked for another hello may send its compatibility ChangeCipherSpec before the answer.
      if (recordType === 20 && this.retried && recordLength === 1 && this.received.at(offset + 5) === 1) return;
      if (recordType !== 22 || recordLength > TLS13_PLAINTEXT_LIMIT) throw new Error("TLS13_CLIENT_SERVER_HELLO");
      const content = copyBytes(this.received, offset + 5, recordLength);
      try { this.handshakeInput.feed(content); } finally { content.close(); }
      const message = this.handshakeInput.next();
      if (message === null) return;
      try { this.serverAnswer(message); } finally { message.close(); }
      return;
    }
    if (recordType === 20) {
      if (recordLength !== 1 || this.received.at(offset + 5) !== 1) throw new Error("TLS13_CLIENT_CCS");
      return;
    }
    if (recordType !== 23) throw new Error("TLS13_CLIENT_RECORD");
    const record = copyBytes(this.received, offset, recordLength + 5);
    try {
      const plaintext = this.traffic.open(record);
      try {
        if (plaintext.type === 21) { checkAlert(plaintext.content, 0, plaintext.content.length); return; }
        if (plaintext.type !== 22) throw new Error("TLS13_CLIENT_HANDSHAKE_TYPE");
        this.handshakeInput.feed(plaintext.content);
        let message = this.handshakeInput.next();
        while (message !== null) {
          try { this.message(message); }
          finally { message.close(); }
          // Finished closed the handshake input.
          if (this.stage === 4) break;
          message = this.handshakeInput.next();
        }
      } finally { wipe(plaintext.content); }
    } finally { record.close(); }
  }

  /** The ServerHello (borrowed): it says which version follows. */
  private serverAnswer(message: Bytes): void {
    if (message.at(0) !== 2) throw new Error("TLS13_CLIENT_SERVER_HELLO");
    const version = serverHelloVersion(message);
    if (version < this.versions.min || version > this.versions.max || (this.retried && version !== TLS13)) {
      this.output.push(plaintextAlert(70));
      throw new Error("TLS_UNSUPPORTED_PROTOCOL");
    }
    if (version === TLS12) {
      const twelve = this.begin12(message);
      twelve.session.keylog = this.keylog;
      this.twelve = twelve;
      const rest = this.handshakeInput.buffered;
      this.advance12(twelve, () => { twelve.resume(rest); });
      return;
    }
    // The keys change after it (RFC 8446 section 5.1).
    if (this.handshakeInput.buffered.length > 0) throw new Error("TLS13_CLIENT_SERVER_HELLO");
    if (isHelloRetry(message)) { this.retry(message); return; }
    this.group = this.own.group;
    const server = parseServerHello(message, this.sessionId, this.group);
    try {
      const secret = this.own.agree(server.keyShare);
      try {
        this.transcript.append(message);
        this.handshakeKeys(secret);
      } finally { wipe(secret); }
    } finally { server.random.close(); server.keyShare.close(); }
  }

  /** A second hello, as the server's HelloRetryRequest (borrowed) asks; its transcript starts with the first one's hash. */
  private retry(message: Bytes): void {
    if (this.retried) throw new Error("TLS13_CLIENT_SERVER_HELLO");
    this.retried = true;
    const asked = parseHelloRetry(message, this.sessionId, this.own.group);
    const random = copyBytes(this.hello, 6, 32);
    const digest = sha256(this.hello);
    try {
      if (asked.group !== this.own.group) {
        const own = new EphemeralKey(asked.group);
        this.own.close();
        this.own = own;
      }
      const hello = clientHello(random, this.sessionId, this.own.share, this.serverName, this.protocols, this.versions, asked.cookie);
      this.hello.close();
      this.hello = hello;
      const transcript = new Bytes(4 + digest.length + message.length + hello.length, "erase");
      // message_hash (RFC 8446 section 4.4.1).
      transcript.push(254); transcript.push(0); transcript.push(0); transcript.push(digest.length);
      transcript.append(digest);
      transcript.append(message);
      transcript.append(hello);
      this.transcript.close();
      this.transcript = transcript;
      this.sendHello();
    } finally { random.close(); digest.close(); if (asked.cookie !== null) asked.cookie.close(); }
  }

  private begin12(answer: Bytes): ClientHandshake12 {
    try {
      return new ClientHandshake12(this.hello, answer, this.sessionId, this.protocols, this.versions.max >= TLS13, this.identity);
    } catch (error) {
      this.output.push(plaintextAlert(alertFor(error instanceof Error ? error.message : "")));
      throw error;
    }
  }

  /** One step of a TLS 1.2 handshake, with what it sends (an alert, if it fails) and what it leaves when complete. */
  private advance12(twelve: ClientHandshake12, step: (twelve: ClientHandshake12) => void): void {
    const session = twelve.session;
    try { step(twelve); }
    catch (error) {
      session.alert(error instanceof Error ? error.message : "");
      throw error;
    } finally {
      for (const record of session.output) this.output.push(record);
      session.output = [];
    }
    if (!twelve.complete) return;
    const keys = session.transfer();
    this.appClient = keys.client;
    this.appServer = keys.server;
    this.exporterSecret = keys.exporter;
    this.alpn = twelve.alpn;
    this.suite = twelve.suite;
    this.group = twelve.group;
    this.chain.der = twelve.chain;
    twelve.chain = [];
    this.stage = 4;
    this.release();
  }

  private message(message: Bytes): void {
    if (this.stage === 0) {
      this.alpn = negotiatedAlpn(message, this.protocols, false);
      if (this.alpn !== "" && this.protocols.indexOf(this.alpn) < 0) throw new Error("TLS13_CLIENT_ALPN");
      this.stage = 1;
    } else if (this.stage === 1 && message.at(0) === 13) {
      // CertificateRequest, once, before the server's Certificate; our answer goes with the client's Finished.
      if (this.certificateRequested) throw new Error("TLS13_CLIENT_HANDSHAKE_ORDER");
      this.requestSignatures = requestSignatures(message);
      this.certificateRequested = true;
    } else if (this.stage === 1) {
      const chain = parseServerCertificate(message);
      try {
        const leaf = parseX509Certificate(chain.entries[0].der);
        try {
          this.leafKeyType = leaf.keyType;
          this.leafSpki = leaf.spkiDer();
        } finally { leaf.close(); }
        for (let i = 0; i < chain.entries.length; i++) this.chain.der.push(copyBytes(chain.entries[i].der, 0, -1));
      } finally { chain.close(); }
      this.stage = 2;
    } else if (this.stage === 2) {
      const proof = parseServerCertificateVerify(message);
      try {
        const algorithm = handshakeAlgorithm(proof.scheme.code, this.leafKeyType);
        if (this.leafSpki === null || algorithm === null) throw new Error("TLS13_CLIENT_CERT_VERIFY_SCHEME");
        const digest = sha256(this.transcript);
        try {
          const signed = certificateVerifyInput(digest, "server");
          try {
            if (!signatureHolds(this.leafKeyType, this.leafSpki, algorithm, signed, proof.signature)) throw new Error("TLS13_CLIENT_CERT_VERIFY_SIGNATURE");
          } finally { wipe(signed); }
        } finally { wipe(digest); }
      } finally { proof.close(); }
      this.stage = 3;
    } else if (this.stage === 3) {
      if (message.at(0) !== 20 || message.length !== 36 || this.serverSecret === null ||
        this.clientSecret === null || this.handshakeSecret === null) throw new Error("TLS13_CLIENT_FINISHED_TYPE");
      // The keys change here, so nothing may follow in the same record (RFC 8446 section 5.1).
      if (this.handshakeInput.buffered.length > 0) throw new Error("TLS13_CLIENT_FINISHED_TRAILING");
      const supplied = copyBytes(message, 4, 32);
      try { verifyFinished(this.serverSecret, this.transcript, supplied); }
      finally { wipe(supplied); }
      if (this.transcript.length + message.length > CLIENT_MAX_TRANSCRIPT) throw new Error("TLS13_CLIENT_TRANSCRIPT_LIMIT");
      this.transcript.append(message);
      this.applicationKeys();
      // Everything the client sends now is sealed by ONE traffic object (record sequence numbers); the
      // transcript grows with the client's Certificate/CertificateVerify before its Finished is computed.
      const clientHandshakeTraffic = trafficFromSecret(this.clientSecret);
      try {
        if (this.certificateRequested) this.authenticate(clientHandshakeTraffic);
        const clientVerify = finishedData(this.clientSecret, this.transcript);
        try {
          const finished = new Bytes(36);
          try {
            finished.push(20); finished.push(0); finished.push(0); finished.push(32);
            finished.append(clientVerify);
            // OpenSSL's client logs its handshake secret as it switches to it, then its application secret.
            this.log("CLIENT_HANDSHAKE_TRAFFIC_SECRET", this.clientSecret);
            if (this.pendingClientTraffic !== null) {
              this.log("CLIENT_TRAFFIC_SECRET_0", this.pendingClientTraffic);
              wipe(this.pendingClientTraffic);
              this.pendingClientTraffic = null;
            }
            this.output.push(clientHandshakeTraffic.seal(22, finished));
          } finally { wipe(finished); }
        } finally { wipe(clientVerify); }
      } finally { clientHandshakeTraffic.close(); }
      this.stage = 4;
      this.release();
      return;
    } else {
      throw new Error("TLS13_CLIENT_HANDSHAKE_ORDER");
    }
    if (this.transcript.length + message.length > CLIENT_MAX_TRANSCRIPT) throw new Error("TLS13_CLIENT_TRANSCRIPT_LIMIT");
    this.transcript.append(message);
  }

  /** The client's answer to a CertificateRequest: Certificate (empty without an identity) and CertificateVerify. */
  private authenticate(traffic: Tls13Traffic): void {
    const identity = this.identity !== null ? this.identity() : null;
    if (identity === null) { this.sendHandshake(traffic, emptyCertificate()); return; }
    if (!listOffers(this.requestSignatures, identity.key.scheme)) {
      // As OpenSSL: no certificate whose key signs with a scheme the server listed, so an empty Certificate.
      closeIdentity(identity);
      this.sendHandshake(traffic, emptyCertificate());
      return;
    }
    try {
      this.sendHandshake(traffic, serverCertificate(identity.chain[0], identity.chain.slice(1)));
      const digest = sha256(this.transcript);
      try {
        const signed = certificateVerifyInput(digest, "client");
        try {
          const signature = identity.key.sign(signed);
          try { this.sendHandshake(traffic, serverCertificateVerify(signature, identity.key.scheme)); }
          finally { wipe(signature); }
        } finally { wipe(signed); }
      } finally { wipe(digest); }
    } finally { closeIdentity(identity); }
  }

  /** Seals an owned handshake message into the output and appends it to the transcript; the message is closed. */
  private sendHandshake(traffic: Tls13Traffic, message: Bytes): void {
    try {
      if (this.transcript.length + message.length > CLIENT_MAX_TRANSCRIPT) throw new Error("TLS13_CLIENT_TRANSCRIPT_LIMIT");
      this.output.push(traffic.seal(22, message));
      this.transcript.append(message);
    } finally { message.close(); }
  }

  /** The transcript goes up to the ServerHello. */
  private handshakeKeys(shared: Bytes): void {
    const zeros = zeroBytes(32);
    const empty = zeroBytes(0);
    const transcript = this.transcript;
    try {
      const early = hkdfExtract(zeros, zeros);
      try {
        const derived = deriveSecret(early, "derived", empty);
        try {
          const handshake = hkdfExtract(derived, shared);
          this.handshakeSecret = handshake;
          this.serverSecret = deriveSecret(handshake, "s hs traffic", transcript);
          this.clientSecret = deriveSecret(handshake, "c hs traffic", transcript);
          this.log("SERVER_HANDSHAKE_TRAFFIC_SECRET", this.serverSecret);
          this.traffic = trafficFromSecret(this.serverSecret);
        } finally { wipe(derived); }
      } finally { wipe(early); }
    } finally { wipe(zeros); empty.close(); }
  }

  private applicationKeys(): void {
    if (this.handshakeSecret === null) throw new Error("TLS13_CLIENT_HANDSHAKE_ORDER");
    const zeros = zeroBytes(32);
    const empty = zeroBytes(0);
    try {
      const derived = deriveSecret(this.handshakeSecret, "derived", empty);
      try {
        const master = hkdfExtract(derived, zeros);
        try {
          const clientSecret = deriveSecret(master, "c ap traffic", this.transcript);
          try {
            const serverSecret = deriveSecret(master, "s ap traffic", this.transcript);
            try {
              this.appClient = applicationTrafficFromSecret(clientSecret);
              this.appServer = applicationTrafficFromSecret(serverSecret);
              this.exporterSecret = deriveSecret(master, "exp master", this.transcript);
              this.log("EXPORTER_SECRET", this.exporterSecret);
              this.log("SERVER_TRAFFIC_SECRET_0", serverSecret);
              if (this.keylog !== null) this.pendingClientTraffic = copyBytes(clientSecret, 0, -1, "erase");
            } finally { wipe(serverSecret); }
          } finally { wipe(clientSecret); }
        } finally { wipe(master); }
      } finally { wipe(derived); }
    } finally { wipe(zeros); empty.close(); }
  }

  private log(label: string, secret: Bytes | null): void {
    // The ClientHello's random: after the 4-byte handshake header and the 2-byte version.
    if (this.keylog !== null && secret !== null) this.keylog(label, keylogHex(this.hello, 6, 32), secret);
  }

  /** Wipes and frees what only the handshake needs: once the application keys exist, or when it is abandoned (idempotent). */
  private release(): void {
    if (this.traffic !== null) { this.traffic.close(); this.traffic = null; }
    if (this.twelve !== null) { this.twelve.close(); this.twelve = null; }
    if (this.serverSecret !== null) { wipe(this.serverSecret); this.serverSecret = null; }
    if (this.clientSecret !== null) { wipe(this.clientSecret); this.clientSecret = null; }
    if (this.handshakeSecret !== null) { wipe(this.handshakeSecret); this.handshakeSecret = null; }
    if (this.leafSpki !== null) { this.leafSpki.close(); this.leafSpki = null; }
    this.own.close();
    this.sessionId.close();
    this.hello.close();
    this.transcript.close();
    this.handshakeInput.close();
  }

  close(): void {
    this.release();
    this.received.close();
    for (let i = 0; i < this.output.length; i++) this.output[i].close();
    this.output = [];
    this.chain.close();
    if (this.appClient !== null) { this.appClient.close(); this.appClient = null; }
    if (this.appServer !== null) { this.appServer.close(); this.appServer = null; }
    if (this.exporterSecret !== null) { wipe(this.exporterSecret); this.exporterSecret = null; }
    if (this.residual !== null) { this.residual.close(); this.residual = null; }
    if (this.pendingClientTraffic !== null) { wipe(this.pendingClientTraffic); this.pendingClientTraffic = null; }
  }
}
