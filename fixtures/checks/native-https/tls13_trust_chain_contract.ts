import { console } from "native:console";
import { Bytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import { fromHex, setByte, wipe } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto";
import { parseX509Certificate, ParsedX509Certificate } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/x509";
import { trustServerCertificateChain } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls13/trust-chain";
import { X509_RSA_DER_HEX } from "./x509_vectors";
import {
  TLS13_CHAIN_INTERMEDIATE_BADCA_DER_HEX, TLS13_CHAIN_INTERMEDIATE_BADKU_DER_HEX,
  TLS13_CHAIN_INTERMEDIATE_DER_HEX, TLS13_CHAIN_INTERMEDIATE_NAMECONSTRAINT_DER_HEX,
  TLS13_CHAIN_LEAF_BADKU_DER_HEX, TLS13_CHAIN_LEAF_CLIENTAUTH_DER_HEX,
  TLS13_CHAIN_LEAF_DER_HEX, TLS13_CHAIN_LEAF_PSS_DER_HEX, TLS13_CHAIN_LEAF_PSS_SALT20_DER_HEX,
  TLS13_CHAIN_LEAF_SHA384_DER_HEX,
  TLS13_CHAIN_ROOT_DER_HEX, TLS13_CHAIN_ROOT_PATH0_DER_HEX,
} from "./tls13_trust_chain_vectors";

function requireValue(ok: boolean, name: string): void { if (!ok) throw new Error("TLS13_TRUST_TEST_" + name); }
function rejects(
  leaf: ParsedX509Certificate, intermediates: Bytes[], anchors: Bytes[], hostname: string, nowMs: number, name: string,
): void {
  let rejected = false;
  try { trustServerCertificateChain(leaf, intermediates, anchors, hostname, nowMs); }
  catch (error) { rejected = true; }
  requireValue(rejected, name);
}

export function runTrustChainContract(): void {
  const root = fromHex(TLS13_CHAIN_ROOT_DER_HEX);
  const intermediate = fromHex(TLS13_CHAIN_INTERMEDIATE_DER_HEX);
  const leafDer = fromHex(TLS13_CHAIN_LEAF_DER_HEX);
  const pssDer = fromHex(TLS13_CHAIN_LEAF_PSS_DER_HEX);
  const unrelated = fromHex(X509_RSA_DER_HEX);
  const rootPath0 = fromHex(TLS13_CHAIN_ROOT_PATH0_DER_HEX);
  const intermediateBadCa = fromHex(TLS13_CHAIN_INTERMEDIATE_BADCA_DER_HEX);
  const intermediateBadKu = fromHex(TLS13_CHAIN_INTERMEDIATE_BADKU_DER_HEX);
  const intermediateNameConstraint = fromHex(TLS13_CHAIN_INTERMEDIATE_NAMECONSTRAINT_DER_HEX);
  const clientAuthDer = fromHex(TLS13_CHAIN_LEAF_CLIENTAUTH_DER_HEX);
  const leafBadKuDer = fromHex(TLS13_CHAIN_LEAF_BADKU_DER_HEX);
  const sha384Der = fromHex(TLS13_CHAIN_LEAF_SHA384_DER_HEX);
  const pssSalt20Der = fromHex(TLS13_CHAIN_LEAF_PSS_SALT20_DER_HEX);
  const leaf = parseX509Certificate(leafDer);
  const pssLeaf = parseX509Certificate(pssDer);
  const clientAuthLeaf = parseX509Certificate(clientAuthDer);
  const badKuLeaf = parseX509Certificate(leafBadKuDer);
  const sha384Leaf = parseX509Certificate(sha384Der);
  const pssSalt20Leaf = parseX509Certificate(pssSalt20Der);
  try {
    const now = leaf.notBeforeMs + 1000;
    trustServerCertificateChain(leaf, [intermediate], [root], "api.chain.test", now);
    trustServerCertificateChain(pssLeaf, [intermediate], [root], "api.chain.test", now);
    trustServerCertificateChain(leaf, [], [intermediate], "api.chain.test", now);
    trustServerCertificateChain(leaf, [intermediate], [unrelated, rootPath0, root], "api.chain.test", now);
    requireValue(root.length > 700 && intermediate.length > 700 && leafDer.length > 800, "BORROWED_INPUTS");
    rejects(leaf, [], [root], "api.chain.test", now, "MISSING_INTERMEDIATE");
    rejects(leaf, [intermediate], [unrelated], "api.chain.test", now, "UNRELATED_ANCHOR");
    rejects(leaf, [intermediate], [root], "wrong.chain.test", now, "CN_NOT_IDENTITY");
    rejects(leaf, [intermediate], [root], "api.chain.test", leaf.notBeforeMs - 1, "NOT_YET_VALID");
    rejects(leaf, [intermediate], [root], "api.chain.test", leaf.notAfterMs + 1, "EXPIRED");
    rejects(leaf, [intermediate], [rootPath0], "api.chain.test", now, "ROOT_PATH_LENGTH");
    rejects(leaf, [intermediateBadCa], [root], "api.chain.test", now, "INTERMEDIATE_NOT_CA");
    rejects(leaf, [intermediateBadKu], [root], "api.chain.test", now, "INTERMEDIATE_NO_KEY_CERT_SIGN");
    rejects(leaf, [intermediateNameConstraint], [root], "api.chain.test", now, "UNSUPPORTED_NAME_CONSTRAINT");
    rejects(clientAuthLeaf, [intermediate], [root], "api.chain.test", now, "LEAF_CLIENT_AUTH_ONLY");
    rejects(badKuLeaf, [intermediate], [root], "api.chain.test", now, "LEAF_NO_DIGITAL_SIGNATURE");
    rejects(sha384Leaf, [intermediate], [root], "api.chain.test", now, "UNSUPPORTED_SHA384_SIGNATURE");
    rejects(pssSalt20Leaf, [intermediate], [root], "api.chain.test", now, "UNSUPPORTED_PSS_SALT_PARAMETER");
    rejects(leaf, [root, intermediate], [root], "api.chain.test", now, "WRONG_ORDER");
    rejects(leaf, [intermediate, intermediate, intermediate, intermediate], [root], "api.chain.test", now, "CHAIN_LIMIT");
    rejects(leaf, [intermediate], [], "api.chain.test", now, "ANCHOR_REQUIRED");
    const tamperedDer = fromHex(TLS13_CHAIN_LEAF_DER_HEX);
    setByte(tamperedDer, tamperedDer.length - 1, tamperedDer.at(tamperedDer.length - 1) ^ 1);
    const tamperedLeaf = parseX509Certificate(tamperedDer);
    try { rejects(tamperedLeaf, [intermediate], [root], "api.chain.test", now, "SIGNATURE_TAMPER"); }
    finally { tamperedLeaf.close(); wipe(tamperedDer); }
  } finally {
    leaf.close(); pssLeaf.close(); clientAuthLeaf.close(); badKuLeaf.close(); sha384Leaf.close(); pssSalt20Leaf.close();
    wipe(root); wipe(intermediate); wipe(leafDer); wipe(pssDer); wipe(unrelated);
    wipe(rootPath0); wipe(intermediateBadCa); wipe(intermediateBadKu); wipe(intermediateNameConstraint);
    wipe(clientAuthDer); wipe(leafBadKuDer); wipe(sha384Der); wipe(pssSalt20Der);
  }
  console.log("TLS13_TRUST_CHAIN_NATIVE_PASS");
}
