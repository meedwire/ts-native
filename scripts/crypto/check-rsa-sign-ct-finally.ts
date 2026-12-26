/** Compile and execute the minimal native catch/rethrow/finally cleanup canary. */
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { buildNativeNetwork, type NativeNetworkArch } from "../network/native-network-build";

const output = resolve("out/network-modules/rsa-sign-ct-finally-canary");
mkdirSync(output, { recursive: true });
const entry = resolve("fixtures/checks/native-https/rsa_sign_ct_finally_canary.ts");
let failed = false;
for (const arch of ["arm64", "x86_64"] as NativeNetworkArch[]) {
  const executable = resolve(output, "finally-" + arch);
  buildNativeNetwork(entry, executable, arch);
  const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 30000 });
  console.log(arch + ": status=" + run.status + " stdout=" + run.stdout.trim() + " stderr=" + run.stderr.trim());
  if (run.status !== 0 || !run.stdout.includes("RSA_CT_CANARY_PASS")) failed = true;
}
if (failed) throw new Error("RSA_CT_CANARY_FINALLY_SKIPPED");
