/**
 * Event-driven TLS 1.3 server handshake, without I/O: feed() takes the
 * client's bytes as they arrive, takeOutput() hands back the server's flight.
 * The ClientHello, flight and Finished checks are the ones of the polling
 * server (server-intake, server-flight).
 *
 * With `certificateCallback`, a ClientHello with an SNI pauses the handshake
 * (`awaitingCertificate`) until the caller picks the certificate for that name
 * and calls resumeCertificate() (Node's SNICallback); the client's bytes meanwhile
 * wait unread. Without a certificate at all, the ClientHello is still read, then
 * the server sends a handshake_failure alert and fails (OpenSSL's "no suitable
 * signature algorithm").
 */
import { Bytes } from "../bytes";
import { copyBytes, wipe } from "../tls/crypto";
import { CertificateSigner, listOffers } from "../tls/signer";
import { HandshakeInput } from "./handshake-input";
import { checkRecordHeader } from "./record-header";
import { TLS13_CIPHERTEXT_LIMIT, TLS13_PLAINTEXT_LIMIT, Tls13Traffic } from "./records";
import { type ParsedClientHello, parseClientHello } from "./server-handshake";
import type { ClientAuthPolicy } from "./server-client-auth";
import { ServerFlight, prepareServerFlight } from "./server-flight";
import type { Tls13Keylog } from "./key-schedule";

const SERVER_MAX_RECORD_BUFFER = TLS13_CIPHERTEXT_LIMIT + 5 + 16384;

/** The ClientHello's secrets and session id, wiped and released. */
function releaseClientHello(client: ParsedClientHello): void {
  wipe(client.random);
  client.sessionId.close();
  wipe(client.keyShare);
}

/** A plaintext fatal no_application_protocol (120) alert record. */
function noApplicationProtocolAlert(): Bytes {
  const record = new Bytes(7);
  const bytes = [21, 3, 3, 0, 2, 2, 120];
  for (let index = 0; index < bytes.length; index++) record.push(bytes[index]!);
  return record;
}

/** A plaintext fatal handshake_failure (40) alert record. */
function handshakeFailureAlert(): Bytes {
  const record = new Bytes(7);
  const bytes = [21, 3, 3, 0, 2, 2, 40];
  for (let index = 0; index < bytes.length; index++) record.push(bytes[index]!);
  return record;
}

export class ServerHandshake {
  done: boolean;
  /**
   * Client authentication (Node's requestCert): set before the first feed. The server then sends a
   * CertificateRequest and `done` also means the client's Certificate/CertificateVerify were read; `judge` gives
   * the verify code of the client's chain and `reject` (rejectUnauthorized) fails the handshake on any verdict
   * but "verified". See server-client-auth.ts for the invariant behind `clientAuthenticated`.
   */
  clientAuth: ClientAuthPolicy | null;
  /** Once done with clientAuth: the client's chain (DER, leaf first, owned by the caller; empty without one). */
  clientChain: Bytes[];
  /** Once done with clientAuth: the chain verified AND the client proved it holds the leaf's key. */
  clientAuthenticated: boolean;
  /** Once done with clientAuth: the chain's verify code ("" when verified). */
  clientVerifyError: string;
  /** No record has been read yet (OpenSSL names an HTTP request on the first one). */
  private firstRecord: boolean;
  alpn: string;
  /** SNI the client sent, "" without one. */
  serverName: string;
  /** Whether ALPN was negotiated (the client offered it and the server has protocols). */
  alpnOffered: boolean;
  /** Reads the client's records once done. */
  appClient: Tls13Traffic | null;
  /** Seals the server's records once done. */
  appServer: Tls13Traffic | null;
  /** exporter_master_secret once done (exportKeyingMaterial). */
  exporterSecret: Bytes | null;
  residual: Bytes | null;
  /** Certificates sent after the leaf (borrowed, like the leaf). */
  certificateChain: Bytes[];
  /**
   * Picks the certificate for the client's SNI (Node's server contexts); null
   * keeps the default. What it returns is borrowed for the connection's life.
   */
  selectCertificate: ((serverName: string) => { certificateDer: Bytes; key: CertificateSigner; chain: Bytes[] } | null) | null;
  /**
   * A server `ALPNCallback`: picks the protocol among the client's offer (after the certificate is
   * chosen), or undefined to refuse with no_application_protocol. It may throw; set before the first feed.
   */
  selectProtocol: ((serverName: string, offered: string[]) => string | undefined) | null;
  /** Pause after a ClientHello with an SNI until resumeCertificate() (set before the first feed). */
  certificateCallback: boolean;
  /** Each secret as OpenSSL logs it for a server (Node's 'keylog'), or null. */
  keylog: Tls13Keylog | null;
  /** Paused: the ClientHello was read, the certificate for `serverName` is awaited. */
  awaitingCertificate: boolean;
  private certificateDer: Bytes | null;
  private key: CertificateSigner | null;
  private pendingHello: Bytes | null;
  private pendingClient: ParsedClientHello | null;
  private protocols: string[];
  private received: Bytes;
  private handshake: HandshakeInput;
  private flight: ServerFlight | null;
  private ccsCount: number;
  private output: Bytes[];

  /** The certificate and key are borrowed for the connection's life; null when the server has none. */
  constructor(certificateDer: Bytes | null, key: CertificateSigner | null, protocols: string[]) {
    this.done = false;
    this.clientAuth = null;
    this.clientChain = [];
    this.clientAuthenticated = false;
    this.clientVerifyError = "";
    this.firstRecord = true;
    this.alpn = "";
    this.serverName = "";
    this.alpnOffered = false;
    this.appClient = null;
    this.appServer = null;
    this.exporterSecret = null;
    this.residual = null;
    this.certificateChain = [];
    this.selectCertificate = null;
    this.certificateCallback = false;
    this.selectProtocol = null;
    this.keylog = null;
    this.awaitingCertificate = false;
    this.pendingHello = null;
    this.pendingClient = null;
    this.certificateDer = certificateDer;
    this.key = key;
    this.protocols = protocols;
    this.received = new Bytes(8192);
    this.handshake = new HandshakeInput();
    this.flight = null;
    this.ccsCount = 0;
    this.output = [];
  }

  takeOutput(): Bytes[] {
    const out = this.output;
    this.output = [];
    return out;
  }

  /** Feeds the client's bytes (borrowed). True once the client's Finished is authenticated. */
  feed(data: Bytes): boolean {
    if (this.done) throw new Error("TLS13_SERVER_HANDSHAKE_DONE");
    // The limit is on what stays buffered: the client's Finished may arrive in
    // one read with any amount of application data after it (the residual).
    this.received.append(data);
    if (this.awaitingCertificate) {
      if (this.received.length > SERVER_MAX_RECORD_BUFFER) throw new Error("TLS13_SERVER_RECORD_LIMIT");
      return false;
    }
    return this.process();
  }

  /**
   * The certificate for the SNI of a paused handshake (null keeps the default),
   * borrowed like the default one; then the records that waited. True once
   * the client's Finished is authenticated.
   */
  resumeCertificate(chosen: { certificateDer: Bytes; key: CertificateSigner; chain: Bytes[] } | null): boolean {
    if (!this.awaitingCertificate || this.pendingHello === null || this.pendingClient === null) throw new Error("TLS13_SERVER_NOT_AWAITING");
    this.awaitingCertificate = false;
    if (chosen !== null) {
      this.certificateDer = chosen.certificateDer;
      this.key = chosen.key;
      this.certificateChain = chosen.chain;
    }
    const hello = this.pendingHello;
    const client = this.pendingClient;
    this.pendingHello = null;
    this.pendingClient = null;
    this.answerHello(hello, client);
    return this.process();
  }

  private process(): boolean {
    let offset = 0;
    while (this.received.length - offset >= 5) {
      checkRecordHeader(this.received, offset, this.flight !== null, this.firstRecord);
      const recordLength = this.received.at(offset + 3) * 256 + this.received.at(offset + 4);
      if (this.received.length - offset < recordLength + 5) break;
      this.firstRecord = false;
      const record = copyBytes(this.received, offset, recordLength + 5);
      offset += recordLength + 5;
      try {
        if (this.flight === null) {
          this.hello(record);
          if (this.awaitingCertificate) {
            const rest = copyBytes(this.received, offset);
            this.received.close();
            this.received = rest;
            return false;
          }
        } else if (this.consumeClient(this.flight, record)) {
          if (this.keylog !== null && this.flight.pendingClientTraffic !== null) {
            this.keylog("CLIENT_TRAFFIC_SECRET_0", this.flight.clientRandomHex, this.flight.pendingClientTraffic);
          }
          this.flight.transferApplicationTraffic();
          this.appClient = this.flight.clientApp;
          this.appServer = this.flight.serverApp;
          this.exporterSecret = this.flight.exporterSecret;
          this.flight.exporterSecret = null;
          this.takeClientAuth(this.flight);
          this.alpn = this.alpnOffered ? this.flight.protocol : "";
          this.residual = copyBytes(this.received, offset);
          this.done = true;
          this.received.close();
          this.flight.close();
          this.flight = null;
          return true;
        }
      } finally { record.close(); }
    }
    if (this.received.length - offset > SERVER_MAX_RECORD_BUFFER) throw new Error("TLS13_SERVER_RECORD_LIMIT");
    const rest = copyBytes(this.received, offset);
    this.received.close();
    this.received = rest;
    return false;
  }

  /** The flight reads one client record; a failed client authentication leaves its alert in the output first. */
  private consumeClient(flight: ServerFlight, record: Bytes): boolean {
    try { return flight.consumeClientFinished(record); }
    catch (error) {
      const alert = flight.takeAlert();
      if (alert !== null) this.output.push(alert);
      throw error;
    }
  }

  /** Moves the verdict and the presented chain out of the flight (which is closed next). */
  private takeClientAuth(flight: ServerFlight): void {
    const auth = flight.auth;
    if (auth === null) return;
    this.clientAuthenticated = auth.authenticated;
    this.clientVerifyError = auth.verifyError;
    this.clientChain = auth.chain;
    auth.chain = [];
  }

  private hello(record: Bytes): void {
    if (record.at(0) === 20 && record.length === 6 && record.at(5) === 1 && this.ccsCount++ < 2) {
      if (record.at(2) !== 3) throw new Error("TLS13_SERVER_RECORD_VERSION");
      return;
    }
    // OpenSSL: before the ClientHello an alert is an unexpected message, not the client's error.
    if (record.at(0) === 21) throw new Error("TLS13_RECORD_UNEXPECTED");
    if (record.at(0) !== 22 || record.length - 5 > TLS13_PLAINTEXT_LIMIT) throw new Error("TLS13_SERVER_CLIENT_HELLO");
    const fragment = copyBytes(record, 5);
    try { this.handshake.feed(fragment); }
    finally { fragment.close(); }
    const hello = this.handshake.next();
    if (hello === null) return;
    let client: ParsedClientHello | null = null;
    try {
      if (this.handshake.buffered.length !== 0) throw new Error("TLS13_SERVER_EXTRA_HELLO");
      client = parseClientHello(hello, this.protocols, this.selectProtocol !== null);
      this.serverName = client.serverName;
      this.alpnOffered = client.alpnOffered;
      const chosen = this.selectCertificate !== null ? this.selectCertificate(client.serverName) : null;
      if (chosen !== null) {
        this.certificateDer = chosen.certificateDer;
        this.key = chosen.key;
        this.certificateChain = chosen.chain;
      }
    } catch (error) {
      hello.close();
      if (client !== null) releaseClientHello(client);
      throw error;
    }
    this.handshake.close();
    if (client === null) throw new Error("TLS13_SERVER_CLIENT_HELLO");
    if (this.certificateCallback && client.serverName.byteLength > 0) {
      this.pendingHello = hello;
      this.pendingClient = client;
      this.awaitingCertificate = true;
      return;
    }
    this.answerHello(hello, client);
  }

  /** The server's flight for a read ClientHello (both are released here). */
  private answerHello(hello: Bytes, client: ParsedClientHello): void {
    try {
      const certificateDer = this.certificateDer;
      const key = this.key;
      if (certificateDer === null || key === null) {
        // OpenSSL: no certificate to sign with; a fatal handshake_failure alert goes to the client.
        this.output.push(handshakeFailureAlert());
        throw new Error("TLS13_SERVER_NO_CERTIFICATE");
      }
      // RFC 8446 4.2.3: the key's scheme must be in the client's list; otherwise handshake_failure (OpenSSL: no suitable
      // signature algorithm). Never sign with a scheme the peer did not offer.
      if (!listOffers(client.signatures, key.scheme)) {
        this.output.push(handshakeFailureAlert());
        throw new Error("TLS13_SERVER_NO_CERTIFICATE");
      }
      // Invariant: the callback runs once, after SNI/certificate selection, and only when the client offered ALPN.
      if (this.selectProtocol !== null && client.alpnOffered) {
        const chosen = this.selectProtocol(client.serverName, client.offered);
        if (chosen === undefined) {
          this.output.push(noApplicationProtocolAlert());
          throw new Error("TLS13_SERVER_NO_APPLICATION_PROTOCOL");
        }
        client.protocol = chosen;
      }
      this.flight = prepareServerFlight(hello, client, certificateDer, key, this.ccsCount, this.certificateChain, this.keylog, this.clientAuth);
      // The flight's records go to the caller, which sends and closes them.
      for (let i = 0; i < this.flight.records.length; i++) this.output.push(this.flight.records[i]);
      this.flight.records = [];
    } finally {
      releaseClientHello(client);
      hello.close();
    }
  }

  close(): void {
    if (this.pendingHello !== null) { this.pendingHello.close(); this.pendingHello = null; }
    if (this.pendingClient !== null) { releaseClientHello(this.pendingClient); this.pendingClient = null; }
    if (this.flight !== null) { this.flight.close(); this.flight = null; }
    if (!this.done) this.received.close();
    if (this.appClient !== null) { this.appClient.close(); this.appClient = null; }
    if (this.appServer !== null) { this.appServer.close(); this.appServer = null; }
    if (this.exporterSecret !== null) { wipe(this.exporterSecret); this.exporterSecret = null; }
    if (this.residual !== null) { this.residual.close(); this.residual = null; }
    for (let i = 0; i < this.clientChain.length; i++) this.clientChain[i].close();
    this.clientChain = [];
  }
}
