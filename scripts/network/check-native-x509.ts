/** Strict, deterministic X.509 parser gate on both Darwin architectures. */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { buildNativeNetwork, runNativeNetwork } from "./native-network-build";

const output = resolve("out/native-x509");
mkdirSync(output, { recursive: true });
const oracle = spawnSync("node", ["scripts/network/native-x509-oracle.ts"], {
  encoding: "utf8", timeout: 30000, maxBuffer: 1048576,
});
writeFileSync(resolve(output, "oracle.log"), oracle.stdout + oracle.stderr);
if (oracle.status !== 0 || !oracle.stdout.includes("X509_NODE_ORACLE_PASS")) {
  throw new Error(oracle.error?.message ?? oracle.stdout + oracle.stderr);
}

const entry = resolve(output, "entry.ts");
writeFileSync(entry, 'import { runX509Contract } from "../../fixtures/checks/native-https/x509_contract";\nrunX509Contract();\n');
const arches: ("arm64" | "x86_64")[] = ["arm64", "x86_64"];
for (const arch of arches) {
  const executable = resolve(output, `x509-${arch}`);
  buildNativeNetwork(entry, executable, arch);
  const result = runNativeNetwork(executable, "X509_PARSER_NATIVE_PASS", arch);
  writeFileSync(executable + ".log", result);
  console.log(`${arch}: ${result.trim()}`);
}
