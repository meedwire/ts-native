// crypto.X509Certificate against Node: names (multiline, RFC 2253 escaping,
// multi-valued RDNs), subjectAltName / infoAccess with node's quoting, serial,
// fingerprints, validity, public key details, PEM round trip, checkHost /
// checkIP / checkIssued, toLegacyObject, errors.
import { console } from "native:console";
import { JSON } from "native:json";
import { Buffer } from "native:buffer";
import { X509Certificate } from "native:crypto";
import { agent1Cert, agent6Cert, ca1Cert } from "../native-tls/tls_keys.ts";
import { ec10Cert, escapingCerts } from "./x509_certs.ts";
import "native:string";

function errorLine(run: () => void): string {
  try {
    run();
    return "no error";
  } catch (error) {
    if (!(error instanceof Error)) return "thrown non-error";
    const e = error as Error & { code?: string };
    return e.name + " " + e.code + ": " + e.message;
  }
}

function show(label: string, cert: X509Certificate): void {
  console.log("==", label);
  console.log("subject", JSON.stringify(cert.subject));
  console.log("issuer", JSON.stringify(cert.issuer));
  console.log("san", JSON.stringify(cert.subjectAltName === undefined ? "<none>" : cert.subjectAltName));
  console.log("info", JSON.stringify(cert.infoAccess === undefined ? "<none>" : cert.infoAccess));
  console.log("serial", cert.serialNumber, "ca", cert.ca);
  console.log("validity", cert.validFrom, "|", cert.validTo, cert.validFromDate.getTime(), cert.validToDate.getTime());
  console.log("sha1", cert.fingerprint);
  console.log("sha256", cert.fingerprint256);
  console.log("sha512", cert.fingerprint512.slice(0, 47));
  const key = cert.publicKey;
  const details = key.asymmetricKeyDetails;
  console.log("key", key.type, key.asymmetricKeyType, details === undefined ? "-" : details.modulusLength, details === undefined ? "-" : details.namedCurve);
  console.log("raw", cert.raw.length, "eku", cert.keyUsage === undefined ? "<none>" : cert.keyUsage.join(","));
}

const agent1 = new X509Certificate(agent1Cert);
const ca1 = new X509Certificate(Buffer.from(ca1Cert));
show("agent1", agent1);
show("ca1", ca1);
show("agent6", new X509Certificate(agent6Cert));
show("ec10", new X509Certificate(ec10Cert));
for (const entry of escapingCerts) {
  const cert = new X509Certificate(entry[1]);
  console.log(entry[0], JSON.stringify(cert.subject), JSON.stringify(cert.subjectAltName === undefined ? "<none>" : cert.subjectAltName),
    JSON.stringify(cert.infoAccess === undefined ? "<none>" : cert.infoAccess));
}

// DER in, PEM out.
const fromDer = new X509Certificate(agent1.raw);
console.log(fromDer.serialNumber === agent1.serialNumber, fromDer.toString() === agent1.toString(), agent1.toJSON() === agent1.toString());
console.log(agent1.toString().split("\n").length, agent1.toString().slice(0, 40));

// Checks.
console.log(agent1.checkHost("agent1"), agent1.checkHost("AGENT1"), agent1.checkHost("other"), agent1.checkIP("127.0.0.1"));
console.log(agent1.checkIssued(ca1), ca1.checkIssued(agent1), ca1.checkIssued(ca1));
console.log(agent1.issuerCertificate === undefined);

// The legacy object (as getPeerCertificate() returns it).
const legacy = agent1.toLegacyObject();
console.log(Object.keys(legacy).join(","));
console.log(legacy.subject.CN, legacy.issuer.CN, legacy.bits, legacy.exponent, legacy.serialNumber, legacy.valid_to);
console.log(legacy.modulus === undefined ? "-" : legacy.modulus.slice(0, 32), legacy.pubkey === undefined ? "-" : legacy.pubkey.length);
const info = legacy.infoAccess;
if (info !== undefined) {
  console.log("info", Object.keys(info).join(","), info["OCSP - URI"]!.join(" | "), info["CA Issuers - URI"]!.join(" | "));
}
const ecLegacy = new X509Certificate(ec10Cert).toLegacyObject();
console.log(Object.keys(ecLegacy).join(","), ecLegacy.asn1Curve, ecLegacy.nistCurve, ecLegacy.bits);

// Errors.
console.log(errorLine(() => { new X509Certificate("not a certificate"); }));
console.log(errorLine(() => { new X509Certificate(Buffer.from([1, 2, 3])); }));
console.log(errorLine(() => { new X509Certificate("-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n"); }));
