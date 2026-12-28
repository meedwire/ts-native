/**
 * The client's side of a TLS 1.2 handshake (RFC 5246), from the ServerHello on: ECDHE signed by the certificate's key, AES-128-GCM.
 *
 * As in TLS 1.3, whether the certificate is trusted is the caller's to decide; what always must hold is the server's signature over this
 * exchange, its Finished, and the mark a server that could have spoken TLS 1.3 leaves (RFC 8446 section 4.1.3).
 */
import "native:string";
import type { Bytes } from "../bytes";
import { copyBytes } from "../tls/crypto";
import { EphemeralKey } from "../tls/ecdhe";
import { signatureAlgorithm, signatureHolds } from "../tls/signature";
import { closeIdentity, type ClientIdentity } from "../tls/signer";
import { parseX509Certificate } from "../tls/x509";
import {
  ECDHE_RSA_AES128_GCM, certificate12, certificateVerify12, clientKeyExchange, parseCertificate12, parseCertificateRequest12, parseServerHello12,
  parseServerKeyExchange, type ServerExchange,
} from "./messages";
import { Session12 } from "./session";

type Stage = "certificate" | "exchange" | "request" | "done" | "keys" | "finished" | "complete";

/** Whether a ServerHello's random (borrowed) ends as a TLS 1.3 server's does when made to speak an older version. */
function markedDowngrade(random: Bytes): boolean {
  const text = random.ascii(24, 32);
  return text === "DOWNGRD\x01" || text === "DOWNGRD\x00";
}

export class ClientHandshake12 {
  readonly session: Session12;
  readonly alpn: string;
  /** The server's certificates, DER, leaf first (owned). */
  chain: Bytes[];
  private readonly identity: (() => ClientIdentity | null) | null;
  readonly suite: number;
  private readonly extendedMaster: boolean;
  private stage: Stage;
  private exchange: ServerExchange | null;
  /** The signatures the server takes from a client's certificate; null when it asked for none. */
  private requested: number[] | null;

  /** `hello` (borrowed) is the client's, `answer` (borrowed) the ServerHello. `offered13`: this client also offered TLS 1.3. */
  constructor(hello: Bytes, answer: Bytes, sessionId: Bytes, protocols: string[], offered13: boolean, identity: (() => ClientIdentity | null) | null) {
    const choice = parseServerHello12(answer, sessionId, protocols);
    if (offered13 && markedDowngrade(choice.random)) { choice.random.close(); throw new Error("TLS12_DOWNGRADE"); }
    if (!choice.secureRenegotiation) { choice.random.close(); throw new Error("TLS12_LEGACY_RENEGOTIATION"); }
    const transcript = copyBytes(hello, 0, -1, "erase");
    transcript.append(answer);
    this.session = new Session12(true, copyBytes(hello, 6, 32), choice.random, transcript);
    this.alpn = choice.protocol;
    this.suite = choice.suite;
    this.extendedMaster = choice.extendedMaster;
    this.identity = identity;
    this.chain = [];
    this.stage = "certificate";
    this.exchange = null;
    this.requested = null;
  }

  /** The key exchange's group. */
  get group(): number { return this.exchange !== null ? this.exchange.group : 0; }
  get complete(): boolean { return this.stage === "complete"; }

  record(wire: Bytes): void {
    if (this.session.record(wire, this.stage === "keys", (message) => { this.message(message); })) this.stage = "finished";
  }
  /** What followed the ServerHello in its record (borrowed). */
  resume(rest: Bytes): void { this.session.take(rest, (message) => { this.message(message); }); }

  private message(message: Bytes): void {
    const kind = message.at(0);
    if (this.stage === "certificate" && kind === 11) {
      this.chain = parseCertificate12(message);
      if (this.chain.length === 0) throw new Error("TLS12_DECODE");
      this.stage = "exchange";
    } else if (this.stage === "exchange" && kind === 12) {
      this.exchange = parseServerKeyExchange(message);
      this.checkExchange(this.exchange);
      this.stage = "request";
    } else if (this.stage === "request" && kind === 13) {
      this.requested = parseCertificateRequest12(message);
      this.stage = "done";
    } else if ((this.stage === "request" || this.stage === "done") && kind === 14 && message.length === 4) {
      this.session.note(message);
      this.answer();
      this.stage = "keys";
      return;
    } else if (this.stage === "finished") {
      this.session.checkFinished(message);
      this.stage = "complete";
      return;
    } else throw new Error("TLS12_MESSAGE_ORDER");
    this.session.note(message);
  }

  /** The certificate's key, of the kind the suite names, signed these parameters for this connection. */
  private checkExchange(exchange: ServerExchange): void {
    const leaf = parseX509Certificate(this.chain[0]!);
    try {
      const algorithm = signatureAlgorithm(exchange.scheme);
      if (algorithm === null || (leaf.keyType === "rsa") !== (this.suite === ECDHE_RSA_AES128_GCM)) throw new Error("TLS12_SIGNATURE_SCHEME");
      const spki = leaf.spkiDer();
      const signed = this.session.signedExchange(exchange.parameters);
      try { if (!signatureHolds(leaf.keyType, spki, algorithm, signed, exchange.signature)) throw new Error("TLS12_SIGNATURE"); }
      finally { spki.close(); signed.close(); }
    } finally { leaf.close(); }
  }

  /** [Certificate], ClientKeyExchange, [CertificateVerify], ChangeCipherSpec, Finished. */
  private answer(): void {
    const exchange = this.exchange;
    if (exchange === null) throw new Error("TLS12_MESSAGE_ORDER");
    const requested = this.requested;
    const identity = requested !== null && this.identity !== null ? this.identity() : null;
    let own: EphemeralKey | null = null;
    try {
      // As OpenSSL: with no key for what the server takes, an empty Certificate.
      const scheme = identity !== null && requested !== null ? identity.key.schemeAmong(requested) : 0;
      if (requested !== null) this.session.send(certificate12(identity !== null && scheme !== 0 ? identity.chain : []));
      own = new EphemeralKey(exchange.group);
      this.session.send(clientKeyExchange(own.share));
      this.session.agree(own, exchange.share, this.extendedMaster);
      if (identity !== null && scheme !== 0) {
        const signature = identity.key.sign(this.session.transcript, scheme);
        try { this.session.send(certificateVerify12(scheme, signature)); } finally { signature.close(); }
      }
      this.session.sendFinished();
    } finally {
      if (own !== null) own.close();
      if (identity !== null) closeIdentity(identity);
    }
  }

  close(): void {
    this.session.close();
    for (const der of this.chain) der.close();
    this.chain = [];
    const exchange = this.exchange;
    if (exchange !== null) {
      exchange.share.close(); exchange.parameters.close(); exchange.signature.close();
      this.exchange = null;
    }
  }
}
