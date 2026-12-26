/** RFC 8448/9846 Certificate framing vectors on both native Darwin targets. */
import { resolve } from "node:path";
import { buildNativeNetwork, runNativeNetwork, type NativeNetworkArch } from "./native-network-build";

for (const arch of ["arm64", "x86_64"] as NativeNetworkArch[]) {
  const executable = resolve("out/network-modules/tls13/tls13_certificate-" + arch);
  buildNativeNetwork("fixtures/checks/native-https/tls13_certificate.ts", executable, arch);
  runNativeNetwork(executable, "TLS13_CERTIFICATE_PASS", arch);
  console.log("PASS tls13_certificate " + arch);
}
