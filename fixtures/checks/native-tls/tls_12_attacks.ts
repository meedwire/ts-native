// native:tls in TLS 1.2, compared with Node: the client's certificate, a server not trusted, and someone between the two who changes the handshake.
import { Buffer } from "native:buffer";
import { rootCert } from "./tls_attack_keys.ts";
import { personCert, personKey, rsaCert, rsaKey } from "./tls_12_keys.ts";
import { merge, only12, runCases, type Case, type Options } from "./tls_12_peer.ts";

const askClient = (reject: boolean): Options => merge(only12, { requestCert: true, rejectUnauthorized: reject, ca: [personCert] });

/** Where the record or message whose first byte is `kind` starts, -1 when it is not there. `inside` looks at the message in the record. */
function recordOf(bytes: Buffer, kind: number, inside: boolean): number {
  let at = 0;
  while (at + 5 < bytes.length) {
    if ((inside ? bytes[at + 5] : bytes[at]) === kind && (!inside || bytes[at] === 22)) return at;
    at += 5 + bytes[at + 3]! * 256 + bytes[at + 4]!;
  }
  return -1;
}
/** One bit changed in the last byte of that record. */
function spoiled(bytes: Buffer, at: number): Buffer {
  const out = Buffer.from(bytes);
  const end = at + 4 + bytes[at + 3]! * 256 + bytes[at + 4]!;
  out[end] = out[end]! ^ 1;
  return out;
}

const cases: Case[] = [
  { label: "client certificate", server: askClient(true), client: { key: personKey, cert: personCert } },
  { label: "client certificate, RSA and of another authority", server: askClient(false), client: { key: rsaKey, cert: rsaCert } },
  { label: "no client certificate", server: askClient(true), codes: true },
  { label: "no client certificate, taken anyway", server: askClient(false) },
  { label: "a server not trusted", server: merge(only12, { key: rsaKey, cert: rsaCert }), client: { ca: [rootCert] }, codes: true },
  {
    label: "TLS 1.3 taken out of the hello", codes: true, change: (fromClient, bytes) => {
      const at = fromClient ? bytes.indexOf(Buffer.from([0, 43, 0, 5, 4, 3, 4, 3, 3])) : -1;
      if (at < 0) return bytes;
      const out = Buffer.from(bytes);
      out[at + 6] = 3;
      return out;
    },
  },
  {
    label: "the server's signature", server: only12, change: (fromClient, bytes) => {
      const at = fromClient ? -1 : recordOf(bytes, 12, true);
      return at < 0 ? bytes : spoiled(bytes, at);
    },
  },
  {
    label: "the keys changed before their time", server: only12, codes: true, change: (fromClient, bytes) => {
      const at = fromClient ? -1 : recordOf(bytes, 11, true);
      return at < 0 ? bytes : Buffer.concat([bytes.subarray(0, at), Buffer.from([20, 3, 3, 0, 1, 1]), bytes.subarray(at)]);
    },
  },
  {
    label: "the client's Finished", server: only12, change: (fromClient, bytes) => {
      const at = fromClient ? recordOf(bytes, 20, false) : -1;
      return at < 0 ? bytes : spoiled(bytes, at + 6);
    },
  },
  {
    label: "a server that cannot renegotiate safely", server: only12, change: (fromClient, bytes) => {
      const at = fromClient ? -1 : bytes.indexOf(Buffer.from([0xff, 1, 0, 1, 0]));
      if (at < 0) return bytes;
      const out = Buffer.from(bytes);
      out[at] = 0xfe;
      return out;
    },
  },
];

runCases(cases);
