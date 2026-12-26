/** Independent oracle followed by native ARM64/x64 chain validation. */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { buildNativeNetwork, runNativeNetwork } from "./native-network-build";

const output = resolve("out/native-trust-chain");
mkdirSync(output, { recursive: true });
const oracle = spawnSync("node", ["scripts/network/tls13_trust_chain_oracle.ts"], {
  encoding: "utf8", timeout: 30000, maxBuffer: 1048576,
});
writeFileSync(resolve(output, "oracle.log"), oracle.stdout + oracle.stderr);
if (oracle.status !== 0 || !oracle.stdout.includes("TLS13_TRUST_CHAIN_ORACLE_PASS")) {
  throw new Error(oracle.error?.message ?? oracle.stdout + oracle.stderr);
}

const entry = resolve(output, "entry.ts");
writeFileSync(entry, 'import { runTrustChainContract } from "../../fixtures/checks/native-https/tls13_trust_chain_contract";\nrunTrustChainContract();\n');
const arches: ("arm64" | "x86_64")[] = ["arm64", "x86_64"];
for (const arch of arches) {
  const executable = resolve(output, `trust-${arch}`);
  buildNativeNetwork(entry, executable, arch);
  const result = runNativeNetwork(executable, "TLS13_TRUST_CHAIN_NATIVE_PASS", arch, 60000);
  writeFileSync(executable + ".log", result);
  console.log(`${arch}: ${result.trim()}`);
}
