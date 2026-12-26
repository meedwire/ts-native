/**
 * Event-driven TLS 1.3 client handshake, without I/O: the ClientHello is ready
 * at construction, feed() takes the server's bytes as they arrive and
 * takeOutput() hands back what to send. The record and message checks are the
 * ones of the blocking Tls13Connection; certificate trust is reported, not
 * enforced (the caller decides, as Node's rejectUnauthorized does), while the
 * CertificateVerify signature and Finished MAC always must hold.
 */
import { Bytes } from "../bytes";
import { listOffers } from "../tls/signer";
import type { CertificateSigner } from "../tls/signer";
import { randomBytes } from "../random";
import { copyBytes, sha256, wipe, zeroBytes } from "../tls/crypto";
import { verifyEcdsaP256Sha256 } from "../tls/p256";
import { verifyRsaPssSha256 } from "../tls/rsa";
import { parseX509Certificate } from "../tls/x509";
import { certificateVerifyInput, emptyCertificate, parseServerCertificate, parseServerCertificateVerify } from "./certificate";
import { negotiatedAlpn } from "./encrypted-extensions";
import { finishedData, verifyFinished } from "./finished";
import { HandshakeInput } from "./handshake-input";
import { clientHello, parseServerHello } from "./hello";
import { deriveSecret, hkdfExtract, keylogHex } from "./key-schedule";
import type { Tls13Keylog } from "./key-schedule";
import { checkAlert, checkRecordHeader } from "./record-header";
import { Tls13Traffic, TLS13_CIPHERTEXT_LIMIT, TLS13_PLAINTEXT_LIMIT } from "./records";
import { applicationTrafficFromSecret, trafficFromSecret } from "./traffic-factory";
import { serverCertificate, serverCertificateVerify } from "./server-handshake";
import { x25519, x25519Base } from "./x25519";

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

/** The certificate chain (DER, leaf first) and RSA or P-256 key a client proves itself with; owned by the handshake once returned. */
export type ClientIdentity = { chain: Bytes[]; key: CertificateSigner };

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
  appClient: Tls13Traffic | null;
  appServer: Tls13Traffic | null;
  /** exporter_master_secret once done (exportKeyingMaterial). */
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
  private scalar: Bytes;
  private hello: Bytes;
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

  constructor(serverName: string, protocols: string[]) {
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
    this.sessionId = randomBytes(32);
    this.scalar = randomBytes(32);
    const publicKey = x25519Base(this.scalar);
    try {
      this.hello = clientHello(random, this.sessionId, publicKey, serverName, protocols);
    } finally { wipe(random); publicKey.close(); }
    this.transcript = copyBytes(this.hello, 0, -1, "erase");
    this.received = new Bytes(8192);
    this.handshakeInput = new HandshakeInput();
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
      checkRecordHeader(this.received, offset, this.traffic !== null, this.firstRecord);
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
    if (this.traffic === null) {
      // OpenSSL: an alert is the server's error; application data is ssl3_read_bytes' unexpected message.
      if (recordType === 21) { checkAlert(this.received, offset + 5, recordLength); return; }
      if (recordType === 23) throw new Error("TLS13_RECORD_UNEXPECTED");
      if (recordType !== 22 || recordLength > TLS13_PLAINTEXT_LIMIT) throw new Error("TLS13_CLIENT_SERVER_HELLO");
      const message = copyBytes(this.received, offset + 5, recordLength);
      try {
        const server = parseServerHello(message, this.sessionId);
        try {
          const secret = x25519(this.scalar, server.keyShare);
          try {
            this.handshakeKeys(secret, message);
            this.transcript.append(message);
          } finally { wipe(secret); }
        } finally { server.random.close(); server.keyShare.close(); }
      } finally { message.close(); }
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
          // Finished closes the handshake input; servers send it in the record of the rest of the flight.
          if (this.stage === 4) break;
          message = this.handshakeInput.next();
        }
      } finally { wipe(plaintext.content); }
    } finally { record.close(); }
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
          if (leaf.keyType !== "rsa" && leaf.keyType !== "ec-p256") throw new Error("TLS13_CLIENT_CERTIFICATE_KEY");
          this.leafKeyType = leaf.keyType;
          this.leafSpki = leaf.spkiDer();
        } finally { leaf.close(); }
        for (let i = 0; i < chain.entries.length; i++) this.chain.der.push(copyBytes(chain.entries[i].der, 0, -1));
      } finally { chain.close(); }
      this.stage = 2;
    } else if (this.stage === 2) {
      const proof = parseServerCertificateVerify(message);
      try {
        if (this.leafSpki === null || (this.leafKeyType === "rsa" && proof.scheme.code !== 0x0804) ||
          (this.leafKeyType === "ec-p256" && proof.scheme.code !== 0x0403)) {
          throw new Error("TLS13_CLIENT_CERT_VERIFY_SCHEME");
        }
        const digest = sha256(this.transcript);
        try {
          const signed = certificateVerifyInput(digest, "server");
          try {
            const valid = this.leafKeyType === "rsa"
              ? verifyRsaPssSha256(this.leafSpki, signed, proof.signature, 32)
              : verifyEcdsaP256Sha256(this.leafSpki, signed, proof.signature);
            if (!valid) throw new Error("TLS13_CLIENT_CERT_VERIFY_SIGNATURE");
          } finally { wipe(signed); }
        } finally { wipe(digest); }
      } finally { proof.close(); }
      this.stage = 3;
    } else if (this.stage === 3) {
      if (message.at(0) !== 20 || message.length !== 36 || this.serverSecret === null ||
        this.clientSecret === null || this.handshakeSecret === null) throw new Error("TLS13_CLIENT_FINISHED_TYPE");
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
      identity.key.close();
      for (let i = 0; i < identity.chain.length; i++) identity.chain[i].close();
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
    } finally {
      identity.key.close();
      for (let i = 0; i < identity.chain.length; i++) identity.chain[i].close();
    }
  }

  /** Seals an owned handshake message into the output and appends it to the transcript; the message is closed. */
  private sendHandshake(traffic: Tls13Traffic, message: Bytes): void {
    try {
      if (this.transcript.length + message.length > CLIENT_MAX_TRANSCRIPT) throw new Error("TLS13_CLIENT_TRANSCRIPT_LIMIT");
      this.output.push(traffic.seal(22, message));
      this.transcript.append(message);
    } finally { message.close(); }
  }

  private handshakeKeys(shared: Bytes, serverMessage: Bytes): void {
    const zeros = zeroBytes(32);
    const empty = zeroBytes(0);
    const transcript = copyBytes(this.hello, 0, -1, "erase");
    try {
      transcript.append(serverMessage);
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
    } finally { wipe(zeros); empty.close(); transcript.close(); }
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

  /** Handshake secrets are no longer needed once the application keys exist. */
  private release(): void {
    if (this.traffic !== null) { this.traffic.close(); this.traffic = null; }
    if (this.serverSecret !== null) { wipe(this.serverSecret); this.serverSecret = null; }
    if (this.clientSecret !== null) { wipe(this.clientSecret); this.clientSecret = null; }
    if (this.handshakeSecret !== null) { wipe(this.handshakeSecret); this.handshakeSecret = null; }
    if (this.leafSpki !== null) { this.leafSpki.close(); this.leafSpki = null; }
    wipe(this.scalar);
    this.sessionId.close();
    this.hello.close();
    this.transcript.close();
    this.handshakeInput.close();
  }

  close(): void {
    this.chain.close();
    if (this.appClient !== null) { this.appClient.close(); this.appClient = null; }
    if (this.appServer !== null) { this.appServer.close(); this.appServer = null; }
    if (this.exporterSecret !== null) { wipe(this.exporterSecret); this.exporterSecret = null; }
    if (this.residual !== null) { this.residual.close(); this.residual = null; }
    if (this.pendingClientTraffic !== null) { wipe(this.pendingClientTraffic); this.pendingClientTraffic = null; }
  }
}
