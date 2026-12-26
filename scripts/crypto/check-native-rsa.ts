/** RSA signature verification gate: independent Node oracle and native ARM/x64. */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { buildNativeNetwork, runNativeNetwork } from "../network/native-network-build";

const output = resolve("out/native-rsa");
mkdirSync(output, { recursive: true });
const oracle = spawnSync("node", ["scripts/crypto/native-rsa-oracle.ts"], {
  encoding: "utf8", timeout: 30000, maxBuffer: 1048576,
});
writeFileSync(resolve(output, "oracle.log"), oracle.stdout + oracle.stderr);
if (oracle.status !== 0 || !oracle.stdout.includes("RSA_NODE_ORACLE_PASS")) {
  throw new Error(oracle.error?.message ?? oracle.stdout + oracle.stderr);
}

const entry = resolve(output, "entry.ts");
writeFileSync(entry, 'import { runRsaSignatures } from "../../fixtures/checks/native-https/rsa_signatures";\nrunRsaSignatures();\n');
const arches: ("arm64" | "x86_64")[] = ["arm64", "x86_64"];
for (const arch of arches) {
  const executable = resolve(output, `rsa-${arch}`);
  buildNativeNetwork(entry, executable, arch);
  const result = runNativeNetwork(executable, "RSA_SIGNATURES_NATIVE_PASS", arch, 60000);
  writeFileSync(executable + ".log", result);
  console.log(`${arch}: ${result.trim()}`);
}
