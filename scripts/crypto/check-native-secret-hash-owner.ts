/** Focused native hash/allocator ownership regression on both Darwin ABIs. */
import { resolve } from "node:path";
import { buildNativeNetwork, runNativeNetwork, type NativeNetworkArch } from "../network/native-network-build";

for (const arch of ["arm64", "x86_64"] as NativeNetworkArch[]) {
  const executable = resolve("out/network-modules/secret-hash-owner/secret-hash-owner-" + arch);
  buildNativeNetwork("fixtures/checks/native-https/secret_hash_owner.ts", executable, arch);
  runNativeNetwork(executable, "SECRET_HASH_OWNER_PASS", arch);
  console.log("SECRET_HASH_OWNER_PASS " + arch);
}
