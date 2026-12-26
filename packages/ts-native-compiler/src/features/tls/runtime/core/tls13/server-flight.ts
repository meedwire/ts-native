/** Shared TLS 1.3 server flight and Finished verification for sequential/cooperative paths. */
import { Bytes } from "../bytes";
import { randomBytes } from "../random";
import { copyBytes, sha256, wipe, zeroBytes } from "../tls/crypto";
import { CertificateSigner, listOffers } from "../tls/signer";
import { certificateVerifyInput } from "./certificate";
import { finishedData, verifyFinished } from "./finished";
import { HandshakeInput } from "./handshake-input";
import { deriveSecret, hkdfExtract, keylogHex } from "./key-schedule";
import type { Tls13Keylog } from "./key-schedule";
import { checkAlert } from "./record-header";
import { Tls13Traffic, TLS13_PLAINTEXT_LIMIT } from "./records";
import { ClientAuth, certificateRequest } from "./server-client-auth";
import type { ClientAuthPolicy } from "./server-client-auth";
import { type ParsedClientHello, encryptedExtensions, serverCertificate,
  serverCertificateVerify, serverHello } from "./server-handshake";
import { applicationTrafficFromSecret, trafficFromSecret } from "./traffic-factory";
import { x25519, x25519Base } from "./x25519";

const MAX_TRANSCRIPT = 65536;
// ServerHello, change_cipher_spec, EncryptedExtensions, CertificateRequest, Certificate, CertificateVerify, Finished.
const MAX_FLIGHT_RECORDS = 7;
const MAX_FLIGHT_BYTES = 65536;

function appendTranscript(transcript: Bytes, message: Bytes): void {
  if (transcript.length + message.length > MAX_TRANSCRIPT) throw new Error("TLS13_SERVER_TRANSCRIPT_LIMIT");
  transcript.append(message);
}

function plaintextRecord(type: number, content: Bytes): Bytes {
  if (content.length > TLS13_PLAINTEXT_LIMIT) throw new Error("TLS13_SERVER_RECORD_LIMIT");
  const wire = new Bytes(content.length + 5);
  try {
    wire.push(type); wire.push(3); wire.push(3);
    wire.push((content.length >>> 8) & 255); wire.push(content.length & 255);
    wire.append(content);
    return wire;
  } catch (error) { wire.close(); throw error; }
}

function enqueue(records: Bytes[], wire: Bytes): void {
  let total = wire.length;
  for (let i = 0; i < records.length; i++) total += records[i].length;
  if (records.length >= MAX_FLIGHT_RECORDS || total > MAX_FLIGHT_BYTES) {
    wire.close();
    throw new Error("TLS13_SERVER_FLIGHT_LIMIT");
  }
  try { records.push(wire); }
  catch (error) { wire.close(); throw error; }
}

function applicationTraffic(handshakeSecret: Bytes, transcript: Bytes, log: ((label: string, secret: Bytes) => void) | null,
  ): { client: Tls13Traffic; server: Tls13Traffic; exporter: Bytes; clientSecret: Bytes | null } {
  const zeros = zeroBytes(32);
  try {
    const empty = zeroBytes(0);
    try {
      const derived = deriveSecret(handshakeSecret, "derived", empty);
      try {
        const master = hkdfExtract(derived, zeros);
        try {
          const clientSecret = deriveSecret(master, "c ap traffic", transcript);
          try {
            const serverSecret = deriveSecret(master, "s ap traffic", transcript);
            try {
              const client = applicationTrafficFromSecret(clientSecret);
              try {
                const server = applicationTrafficFromSecret(serverSecret);
                // exporter_master_secret, for exportKeyingMaterial (RFC 8446 §7.5).
                try {
                  const exporter = deriveSecret(master, "exp master", transcript);
                  // OpenSSL's server logs these as it sends its Finished; the client's secret once that Finished arrives.
                  if (log !== null) { log("EXPORTER_SECRET", exporter); log("SERVER_TRAFFIC_SECRET_0", serverSecret); }
                  return { client, server, exporter, clientSecret: log !== null ? copyBytes(clientSecret, 0, -1, "erase") : null };
                }
                catch (error) { server.close(); throw error; }
              } catch (error) { client.close(); throw error; }
            } finally { wipe(serverSecret); }
          } finally { wipe(clientSecret); }
        } finally { wipe(master); }
      } finally { wipe(derived); }
    } finally { empty.close(); }
  } finally { wipe(zeros); }
}

/** Owns six wire records and every retained handshake/application secret. */
export class ServerFlight {
  records: Bytes[];
  clientSecret: Bytes;
  transcript: Bytes;
  clientHandshake: Tls13Traffic;
  clientApp: Tls13Traffic;
  serverApp: Tls13Traffic;
  finishedInput: HandshakeInput;
  protocol: string;
  ccsCount: number;
  finished: boolean;
  closed: boolean;
  handshakeReleased: boolean;
  applicationTransferred: boolean;
  /** exporter_master_secret; handed to the engine with the application keys. */
  exporterSecret: Bytes | null;
  /** client_application_traffic_secret_0 and the ClientHello random, for the keylog once the client's Finished arrives. */
  pendingClientTraffic: Bytes | null;
  clientRandomHex: string;
  /** The client authentication this server asked for (CertificateRequest sent), or null. */
  auth: ClientAuth | null;
  /** A sealed fatal alert for the client after a failed client authentication; the engine sends it. */
  pendingAlert: Bytes | null;

  constructor(records: Bytes[], clientSecret: Bytes, transcript: Bytes, clientHandshake: Tls13Traffic,
    clientApp: Tls13Traffic, serverApp: Tls13Traffic, finishedInput: HandshakeInput,
    protocol: string, ccsCount: number, exporterSecret: Bytes | null = null) {
    this.exporterSecret = exporterSecret;
    this.pendingClientTraffic = null;
    this.clientRandomHex = "";
    this.auth = null;
    this.pendingAlert = null;
    this.records = records;
    this.clientSecret = clientSecret;
    this.transcript = transcript;
    this.clientHandshake = clientHandshake;
    this.clientApp = clientApp;
    this.serverApp = serverApp;
    this.finishedInput = finishedInput;
    this.protocol = protocol;
    this.ccsCount = ccsCount;
    this.finished = false;
    this.closed = false;
    this.handshakeReleased = false;
    this.applicationTransferred = false;
  }

  /** Hands both application traffic keys to their new owner; close() then leaves them alone. */
  transferApplicationTraffic(): void {
    if (this.closed || !this.finished || this.applicationTransferred) throw new Error("TLS13_SERVER_TRANSFER");
    this.applicationTransferred = true;
  }

  /** The alert for the engine to send (owned by the caller), once. */
  takeAlert(): Bytes | null {
    const alert = this.pendingAlert;
    this.pendingAlert = null;
    return alert;
  }

  /** The record is borrowed. Returns true only after authenticated Finished (and client authentication, when asked). */
  consumeClientFinished(record: Bytes): boolean {
    if (this.closed || this.finished) throw new Error("TLS13_SERVER_FINISHED_STATE");
    if (record.at(0) === 20 && record.length === 6 && record.at(5) === 1 && this.ccsCount++ < 2) {
      if (record.at(2) !== 3) throw new Error("TLS13_SERVER_RECORD_VERSION");
      return false;
    }
    if (record.at(2) !== 3) throw new Error("TLS13_SERVER_RECORD_VERSION");
    if (record.at(0) !== 23) throw new Error("TLS13_SERVER_FINISHED_RECORD");
    const plaintext = this.clientHandshake.open(record);
    try {
      if (plaintext.type === 21) { checkAlert(plaintext.content, 0, plaintext.content.length); return false; }
      if (plaintext.type !== 22) throw new Error("TLS13_SERVER_FINISHED_TYPE");
      this.finishedInput.feed(plaintext.content);
      let message = this.finishedInput.next();
      while (message !== null) {
        try { if (this.clientMessage(message)) return true; }
        finally { message.close(); }
        message = this.finishedInput.next();
      }
      return false;
    } finally { wipe(plaintext.content); }
  }

  /** One client handshake message: Certificate, then CertificateVerify (when asked for), then Finished. */
  private clientMessage(message: Bytes): boolean {
    const auth = this.auth;
    if (auth !== null && auth.stage < 2) {
      try {
        if (auth.stage === 0) auth.onCertificate(message, this.transcript);
        else auth.onVerify(message, this.transcript);
      } catch (error) {
        this.sealAlert(auth.alert);
        throw error;
      }
      return false;
    }
    if (message.at(0) !== 20 || message.length !== 36 || this.finishedInput.buffered.length !== 0) {
      throw new Error("TLS13_SERVER_FINISHED_MESSAGE");
    }
    const supplied = copyBytes(message, 4, 32);
    try { verifyFinished(this.clientSecret, this.transcript, supplied); }
    finally { wipe(supplied); }
    if (auth !== null) auth.complete();
    this.finished = true;
    this.releaseHandshake();
    return true;
  }

  /** Seals a fatal alert with the server's application key (the server's write key after its Finished). */
  private sealAlert(alert: number): void {
    if (alert === 0 || this.pendingAlert !== null) return;
    const content = new Bytes(2);
    try {
      content.push(2); content.push(alert);
      this.pendingAlert = this.serverApp.seal(21, content);
    } finally { content.close(); }
  }

  private releaseHandshake(): void {
    if (this.handshakeReleased) return;
    this.handshakeReleased = true;
    wipe(this.clientSecret);
    this.transcript.close();
    this.clientHandshake.close();
    this.finishedInput.close();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (let i = 0; i < this.records.length; i++) this.records[i].close();
    this.records.length = 0;
    if (this.pendingAlert !== null) { this.pendingAlert.close(); this.pendingAlert = null; }
    if (this.auth !== null) { this.auth.close(); this.auth = null; }
    this.releaseHandshake();
    if (!this.applicationTransferred) {
      this.clientApp.close();
      this.serverApp.close();
      if (this.exporterSecret !== null) { wipe(this.exporterSecret); this.exporterSecret = null; }
      if (this.pendingClientTraffic !== null) { wipe(this.pendingClientTraffic); this.pendingClientTraffic = null; }
    }
  }
}

/** Borrowed input and key; returned flight owns every retained allocation. */
export function prepareServerFlight(hello: Bytes, client: ParsedClientHello, certificateDer: Bytes,
  key: CertificateSigner, ccsCount: number, chain: Bytes[] = [], keylog: Tls13Keylog | null = null,
  clientAuth: ClientAuthPolicy | null = null): ServerFlight {
  // Never sign with a scheme the client did not list (the engine answers handshake_failure before getting here).
  if (!listOffers(client.signatures, key.scheme)) throw new Error("TLS13_SERVER_SIGNATURE_SCHEME");
  // The ClientHello's random: after the 4-byte handshake header and the 2-byte version.
  const clientRandomHex = keylog !== null ? keylogHex(hello, 6, 32) : "";
  const log = keylog !== null ? (label: string, secret: Bytes): void => { keylog(label, clientRandomHex, secret); } : null;
  const records: Bytes[] = [];
  let transcript: Bytes | null = null;
  let scalar: Bytes | null = null;
  let shared: Bytes | null = null;
  let handshakeSecret: Bytes | null = null;
  let serverSecret: Bytes | null = null;
  let clientSecret: Bytes | null = null;
  let serverHandshake: Tls13Traffic | null = null;
  let clientHandshake: Tls13Traffic | null = null;
  let clientApp: Tls13Traffic | null = null;
  let serverApp: Tls13Traffic | null = null;
  let exporter: Bytes | null = null;
  let finishedInput: HandshakeInput | null = null;
  try {
    transcript = copyBytes(hello, 0, -1, "erase");
    scalar = randomBytes(32);
    const publicKey = x25519Base(scalar);
    try {
      shared = x25519(scalar, client.keyShare);
      const random = randomBytes(32);
      try {
        const response = serverHello(random, client.sessionId, publicKey);
        try { enqueue(records, plaintextRecord(22, response)); appendTranscript(transcript, response); }
        finally { response.close(); }
      } finally { wipe(random); }
    } finally { publicKey.close(); }
    const zeros = zeroBytes(32);
    try {
      const empty = zeroBytes(0);
      try {
        const early = hkdfExtract(zeros, zeros);
        try {
          const derived = deriveSecret(early, "derived", empty);
          try {
            handshakeSecret = hkdfExtract(derived, shared);
            serverSecret = deriveSecret(handshakeSecret, "s hs traffic", transcript);
            clientSecret = deriveSecret(handshakeSecret, "c hs traffic", transcript);
            if (log !== null) { log("SERVER_HANDSHAKE_TRAFFIC_SECRET", serverSecret); log("CLIENT_HANDSHAKE_TRAFFIC_SECRET", clientSecret); }
            serverHandshake = trafficFromSecret(serverSecret);
            clientHandshake = trafficFromSecret(clientSecret);
          } finally { wipe(derived); }
        } finally { wipe(early); }
      } finally { empty.close(); }
    } finally { wipe(zeros); }
    const ccs = new Bytes(1);
    try { ccs.push(1); enqueue(records, plaintextRecord(20, ccs)); }
    finally { ccs.close(); }
    const extensions = encryptedExtensions(client.protocol, client.alpnOffered);
    try { enqueue(records, serverHandshake.seal(22, extensions)); appendTranscript(transcript, extensions); }
    finally { extensions.close(); }
    if (clientAuth !== null) {
      const request = certificateRequest();
      try { enqueue(records, serverHandshake.seal(22, request)); appendTranscript(transcript, request); }
      finally { request.close(); }
    }
    const certificate = serverCertificate(certificateDer, chain);
    try { enqueue(records, serverHandshake.seal(22, certificate)); appendTranscript(transcript, certificate); }
    finally { certificate.close(); }
    const digest = sha256(transcript);
    try {
      const signingInput = certificateVerifyInput(digest, "server");
      try {
        const signature = key.sign(signingInput);
        try {
          const proof = serverCertificateVerify(signature, key.scheme);
          try { enqueue(records, serverHandshake.seal(22, proof)); appendTranscript(transcript, proof); }
          finally { proof.close(); }
        } finally { wipe(signature); }
      } finally { wipe(signingInput); }
    } finally { wipe(digest); }
    const verify = finishedData(serverSecret, transcript);
    try {
      const finished = new Bytes(36, "erase");
      try {
        finished.push(20); finished.push(0); finished.push(0); finished.push(32); finished.append(verify);
        enqueue(records, serverHandshake.seal(22, finished));
        appendTranscript(transcript, finished);
      } finally { wipe(finished); }
    } finally { wipe(verify); }
    const app = applicationTraffic(handshakeSecret, transcript, log);
    clientApp = app.client;
    serverApp = app.server;
    exporter = app.exporter;
    finishedInput = new HandshakeInput();
    const flight = new ServerFlight(records, clientSecret, transcript, clientHandshake,
      clientApp, serverApp, finishedInput, client.protocol, ccsCount, exporter);
    flight.pendingClientTraffic = app.clientSecret;
    flight.clientRandomHex = clientRandomHex;
    if (clientAuth !== null) flight.auth = new ClientAuth(clientAuth);
    exporter = null;
    transcript = null;
    clientSecret = null;
    clientHandshake = null;
    clientApp = null;
    serverApp = null;
    finishedInput = null;
    return flight;
  } catch (error) {
    for (let i = 0; i < records.length; i++) records[i].close();
    if (transcript !== null) transcript.close();
    if (clientSecret !== null) wipe(clientSecret);
    if (clientHandshake !== null) clientHandshake.close();
    if (clientApp !== null) clientApp.close();
    if (serverApp !== null) serverApp.close();
    if (exporter !== null) wipe(exporter);
    if (finishedInput !== null) finishedInput.close();
    throw error;
  } finally {
    if (scalar !== null) wipe(scalar);
    if (shared !== null) wipe(shared);
    if (handshakeSecret !== null) wipe(handshakeSecret);
    if (serverSecret !== null) wipe(serverSecret);
    if (serverHandshake !== null) serverHandshake.close();
  }
}
