// native:tls: a chain as the real authorities make it (P-521 signs a P-384 intermediate with SHA-512, which signs with SHA-384), honest and
// tampered at each signature: the same as Node.
import { runCases } from "./tls_12_peer.ts";
import { curveCert, curveKey, curveMiddleCert, curveRootCert, curveTamperedCert, curveTamperedMiddleCert } from "./tls_curve_keys.ts";

const size = 100;
const client = { ca: [curveRootCert] };
runCases([
  { label: "honest", size, client, server: { key: curveKey, cert: curveCert + curveMiddleCert } },
  { label: "another root", codes: true, server: { key: curveKey, cert: curveCert + curveMiddleCert } },
  { label: "tampered P-384 signature", codes: true, client, server: { key: curveKey, cert: curveTamperedCert + curveMiddleCert } },
  { label: "tampered P-521 signature", codes: true, client, server: { key: curveKey, cert: curveCert + curveTamperedMiddleCert } },
]);
