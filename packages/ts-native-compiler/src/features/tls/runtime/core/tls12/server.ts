/** The server's side of a TLS 1.2 handshake (RFC 5246), from the ClientHello on: ECDHE signed by the certificate's key, AES-128-GCM. */
import { Bytes, bytesFromText } from "../bytes";
import { randomBytes } from "../random";
import { copyBytes, setByte } from "../tls/crypto";
import { EphemeralKey, GROUP_P256, GROUPS } from "../tls/ecdhe";
import { SCHEME_ECDSA_P256_SHA256, type CertificateSigner } from "../tls/signer";
import { ClientAuth, type ClientAuthPolicy } from "../tls13/server-client-auth";
import type { ParsedClientHello } from "../tls13/server-handshake";
import {
  ECDHE_ECDSA_AES128_GCM, ECDHE_RSA_AES128_GCM, certificate12, certificateRequest12, emptyMessage, exchangeParameters, parseCertificate12,
  parseCertificateVerify12, parseClientKeyExchange, serverHello12, serverKeyExchange,
} from "./messages";
import { Session12 } from "./session";

type Stage = "certificate" | "exchange" | "verify" | "keys" | "finished" | "complete";

/** The server's random; `marked` when it could have spoken TLS 1.3, for a client that could too (RFC 8446 section 4.1.3). */
function serverRandom(marked: boolean): Bytes {
  const random = randomBytes(32);
  if (!marked) return random;
  const mark = bytesFromText("DOWNGRD\x01");
  for (let i = 0; i < mark.length; i++) setByte(random, 24 + i, mark.at(i));
  mark.close();
  return random;
}

export class ServerHandshake12 {
  readonly session: Session12;
  /** The client's certificate and what came of it; null when none was asked for. */
  readonly auth: ClientAuth | null;
  readonly suite: number;
  private readonly own: EphemeralKey;
  private readonly extendedMaster: boolean;
  private stage: Stage;

  /** Everything given is borrowed. `prefers13`: this server also speaks TLS 1.3. */
  constructor(hello: Bytes, client: ParsedClientHello, chain: Bytes[], key: CertificateSigner, prefers13: boolean, policy: ClientAuthPolicy | null) {
    const suite = key.scheme === SCHEME_ECDSA_P256_SHA256 ? ECDHE_ECDSA_AES128_GCM : ECDHE_RSA_AES128_GCM;
    const scheme = key.schemeAmong(client.signatures);
    // A client that lists no group takes any (RFC 8422 section 4); all have P-256.
    const group = client.groups.length === 0 ? GROUP_P256 : GROUPS.find((one) => client.groups.indexOf(one) >= 0);
    if (client.suites.indexOf(suite) < 0 || group === undefined) throw new Error("TLS_NO_SHARED_CIPHER");
    if (scheme === 0) throw new Error("TLS13_SERVER_NO_CERTIFICATE");
    this.suite = suite;
    this.extendedMaster = client.extendedMaster;
    this.auth = policy !== null ? new ClientAuth(policy) : null;
    this.stage = policy !== null ? "certificate" : "exchange";
    this.own = new EphemeralKey(group);
    const session = new Session12(false, copyBytes(client.random), serverRandom(prefers13), copyBytes(hello, 0, -1, "erase"));
    this.session = session;
    session.send(serverHello12({
      random: session.serverRandom, suite, extendedMaster: client.extendedMaster, secureRenegotiation: client.secureRenegotiation,
      protocol: client.alpnOffered ? client.protocol : "",
    }));
    session.send(certificate12(chain));
    const parameters = exchangeParameters(group, this.own.share);
    const signed = session.signedExchange(parameters);
    const signature = key.sign(signed, scheme);
    session.send(serverKeyExchange(parameters, scheme, signature));
    parameters.close(); signed.close(); signature.close();
    if (policy !== null) session.send(certificateRequest12());
    session.send(emptyMessage(14));
  }

  get complete(): boolean { return this.stage === "complete"; }

  record(wire: Bytes): void {
    if (this.session.record(wire, this.stage === "keys", (message) => { this.message(message); })) this.stage = "finished";
  }

  private message(message: Bytes): void {
    const kind = message.at(0);
    const auth = this.auth;
    if (this.stage === "certificate" && kind === 11 && auth !== null) {
      auth.present(parseCertificate12(message));
      this.session.note(message);
      this.stage = "exchange";
    } else if (this.stage === "exchange" && kind === 16) {
      const share = parseClientKeyExchange(message);
      this.session.note(message);
      try { this.session.agree(this.own, share, this.extendedMaster); } finally { share.close(); }
      this.stage = auth !== null && auth.chain.length > 0 ? "verify" : "keys";
    } else if (this.stage === "verify" && kind === 15 && auth !== null) {
      const proof = parseCertificateVerify12(message);
      try { auth.prove12(proof.scheme, this.session.transcript, proof.signature); } finally { proof.signature.close(); }
      this.session.note(message);
      this.stage = "keys";
    } else if (this.stage === "finished") {
      this.session.checkFinished(message);
      if (auth !== null) auth.complete();
      this.session.sendFinished();
      this.stage = "complete";
    } else throw new Error("TLS12_MESSAGE_ORDER");
  }

  close(): void {
    this.session.close();
    this.own.close();
    if (this.auth !== null) this.auth.close();
  }
}
