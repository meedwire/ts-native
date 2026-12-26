/** Exercise the kernel RNG ABI on both Darwin backends; not an entropy audit. */
import { writeFileSync } from "node:fs";
import { buildNativeNetwork, runNativeNetwork } from "../network/native-network-build.ts";

for (const arch of ["arm64", "x86_64"] as const) {
  const output = `out/network-modules/kernel-random-${arch}`;
  buildNativeNetwork("fixtures/checks/native-https/kernel_random.ts", output, arch);
  writeFileSync(output + ".log", runNativeNetwork(output, "KERNEL_RANDOM_PASS", arch));
}
console.log("KERNEL_RANDOM_ABI_PASS arm64+x86_64");
