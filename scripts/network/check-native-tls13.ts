/** Native assembly acceptance for the TLS 1.3 key schedule and record seams. */
import { resolve } from "node:path";
import { createCipheriv } from "node:crypto";
import { buildNativeNetwork, runNativeNetwork, type NativeNetworkArch } from "./native-network-build";

const key = Buffer.from("9f02283b6c9c07efc26bb9f2ac92e356", "hex");
const iv = Buffer.from("cf782b88dd83549aadf1e984", "hex");
const header = Buffer.from("1703030014", "hex");
const cipher = createCipheriv("aes-128-gcm", key, iv);
cipher.setAAD(header);
const sealed = Buffer.concat([cipher.update(Buffer.from("41424317", "hex")), cipher.final(), cipher.getAuthTag()]);
if (Buffer.concat([header, sealed]).toString("hex") !== "17030300147f29cc4e74728deda744cba1fd6b41db5554c852") {
  throw new Error("TLS13_NODE_RECORD_ORACLE");
}
// RFC 8446 §5.3 nonce: IV XOR the 64-bit big-endian sequence number.
for (const [sequence, expected] of [
  [70000, "1703030014e28d8804f9cc6c0fc4a7d79e45d980508abb3ebb"],
  [16777215, "170303001418b29aef1eb6e740b139f2453769a85e2453bb0a"],
] as const) {
  const nonce = Buffer.from(iv);
  const encoded = Buffer.alloc(8);
  encoded.writeBigUInt64BE(BigInt(sequence));
  for (let i = 0; i < 8; i++) nonce[4 + i] ^= encoded[i];
  const late = createCipheriv("aes-128-gcm", key, nonce);
  late.setAAD(header);
  const wire = Buffer.concat([header, late.update(Buffer.from("41424317", "hex")), late.final(), late.getAuthTag()]);
  if (wire.toString("hex") !== expected) throw new Error("TLS13_NODE_RECORD_SEQUENCE_ORACLE " + sequence);
}

const cases = [
  { fixture: "tls13_key_schedule", marker: "TLS13_KEY_SCHEDULE_PASS" },
  { fixture: "tls13_records", marker: "TLS13_RECORDS_PASS" },
  { fixture: "tls13_hello", marker: "TLS13_HELLO_PASS" },
  { fixture: "tls13_finished", marker: "TLS13_FINISHED_PASS" },
  { fixture: "tls13_handshake_input", marker: "TLS13_HANDSHAKE_INPUT_PASS" },
  { fixture: "tls13_server_handshake", marker: "TLS13_SERVER_HANDSHAKE_PASS" },
];
const arches: NativeNetworkArch[] = ["arm64", "x86_64"];
for (const arch of arches) {
  for (const check of cases) {
    const executable = resolve("out/network-modules/tls13/" + check.fixture + "-" + arch);
    buildNativeNetwork("fixtures/checks/native-https/" + check.fixture + ".ts", executable, arch);
    runNativeNetwork(executable, check.marker, arch);
    console.log("PASS " + check.fixture + " " + arch);
  }
}
console.log("NATIVE_TLS13_PRIMITIVES_PASS");
