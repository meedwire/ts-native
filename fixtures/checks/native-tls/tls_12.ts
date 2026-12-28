// native:tls in TLS 1.2, compared with Node: which version each pair of settings comes to, and what the two ends report of it.
import { rsaCert, rsaKey } from "./tls_12_keys.ts";
import { merge, only12, runCases, type Case } from "./tls_12_peer.ts";

const cases: Case[] = [
  { label: "both take both", size: 200000 },
  { label: "server up to 1.2", server: only12, size: 200000 },
  { label: "client up to 1.2", client: only12 },
  { label: "client from 1.3, server up to 1.2", server: only12, client: { minVersion: "TLSv1.3" }, codes: true },
  { label: "client up to 1.2, server from 1.3", server: { minVersion: "TLSv1.3" }, client: only12, codes: true },
  { label: "secureProtocol TLSv1_2_method", client: { secureProtocol: "TLSv1_2_method" } },
  { label: "secureProtocol TLS_method", client: { secureProtocol: "TLS_method" } },
  { label: "client up to 1.1", client: { maxVersion: "TLSv1.1" }, codes: true },
  { label: "client from 1.3 up to 1.2", client: { minVersion: "TLSv1.3", maxVersion: "TLSv1.2" }, codes: true },
  { label: "RSA", server: merge(only12, { key: rsaKey, cert: rsaCert }) },
  { label: "ALPN", server: merge(only12, { ALPNProtocols: ["h2", "http/1.1"] }), client: { ALPNProtocols: ["http/1.1"] } },
];

runCases(cases);
