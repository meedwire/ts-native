import { console } from "native:console";
import { Bytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import { copyBytes, fromHex, setByte, zeroBytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto";
import {
  certificateVerifyInput, certificateVerifyScheme, parseServerCertificate,
  parseServerCertificateVerify, TLS13_CERTIFICATE_MESSAGE_LIMIT,
} from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls13/certificate";

function check(ok: boolean, label: string): void { if (!ok) throw new Error(label); }
function reject(action: () => void, expected: string): void {
  let matched = false;
  try { action(); }
  catch (error) {
    if (error instanceof Error && error.message === expected) matched = true;
    else throw error;
  }
  if (!matched) throw new Error("TLS13_CERTIFICATE_EXPECTED_" + expected);
}
function equalBytes(actual: Bytes, expected: Bytes, offset: number, length: number): void {
  check(actual.length === length, "TLS13_CERTIFICATE_BYTE_LENGTH");
  for (let i = 0; i < length; i++) check(actual.at(i) === expected.at(offset + i), "TLS13_CERTIFICATE_BYTES");
}
function handshake(type: number, body: Bytes): Bytes {
  const wire = new Bytes(body.length + 4);
  wire.push(type);
  wire.push((body.length >>> 16) & 255);
  wire.push((body.length >>> 8) & 255);
  wire.push(body.length & 255);
  wire.append(body);
  return wire;
}
function syntheticChain(count: number): Bytes {
  const body = new Bytes(4 + count * 6);
  body.push(0); // server certificate_request_context
  const listLength = count * 6;
  body.push((listLength >>> 16) & 255); body.push((listLength >>> 8) & 255); body.push(listLength & 255);
  for (let i = 0; i < count; i++) {
    body.push(0); body.push(0); body.push(1); body.push(48); // one opaque DER octet
    body.push(0); body.push(0); // no CertificateEntry extensions
  }
  try { return handshake(11, body); } finally { body.close(); }
}

// RFC 8448 Section 3: complete Certificate and CertificateVerify messages.
const certificateHex =
  "0b0001b9000001b50001b0308201ac30820115a003020102020102300d06092a864886f70d01010b0500300e310c300a" +
  "06035504031303727361301e170d3136303733303031323335395a170d3236303733303031323335395a300e310c300a" +
  "0603550403130372736130819f300d06092a864886f70d010101050003818d0030818902818100b4bb498f8279303d98" +
  "0836399b36c6988c0c68de55e1bdb826d3901a2461eafd2de49a91d015abbc9a95137ace6c1af19eaa6af98c7ced4312" +
  "0998e187a80ee0ccb0524b1b018c3e0b63264d449a6d38e22a5fda430846748030530ef0461c8ca9d9efbfae8ea6d1d0" +
  "3e2bd193eff0ab9a8002c47428a6d35a8d88d79f7f1e3f0203010001a31a301830090603551d1304023000300b060355" +
  "1d0f0404030205a0300d06092a864886f70d01010b05000381810085aad2a0e5b9276b908c65f73a7267170618a54c5f" +
  "8a7b337d2df7a594365417f2eae8f8a58c8f8172f9319cf36b7fd6c55b80f21a03015156726096fd335e5e67f2dbf102" +
  "702e608ccae6bec1fc63a42a99be5c3eb7107c3c54e9b9eb2bd5203b1c3b84e0a8b2f759409ba3eac9d91d402dcc0cc8" +
  "f8961229ac9187b42b4de10000";
const verifyHex =
  "0f000084080400805a747c5d88fa9bd2e55ab085a61015b7211f824cd484145ab3ff52f1fda8477b0b7abc90db78e2d3" +
  "3a5c141a078653fa6bef780c5ea248eeaaa785c4f394cab6d30bbe8d4859ee511f602957b15411ac027671459e46445c" +
  "9ea58c181e818e95b8c3fb0bf3278409d3be152a3da5043e063dda65cdf5aea20d53dfacd42f74f3";

function run(): void {
  const certificate = fromHex(certificateHex);
  const verify = fromHex(verifyHex);
  try {
    const parsed = parseServerCertificate(certificate);
    try {
      check(parsed.entries.length === 1 && parsed.entries[0].extensions.length === 0, "RFC8448_CERTIFICATE_CHAIN");
      equalBytes(parsed.entries[0].der, certificate, 11, 432);
      setByte(certificate, 11, 0);
      check(parsed.entries[0].der.at(0) === 48, "TLS13_CERTIFICATE_OWNERSHIP");
    } finally { parsed.close(); parsed.close(); }

    const signed = parseServerCertificateVerify(verify);
    try {
      check(signed.scheme.code === 0x0804 && signed.scheme.name === "rsa_pss_rsae_sha256" &&
        signed.scheme.keyType === "rsa" && signed.scheme.hash === "sha256", "RFC8448_CERTIFICATE_SCHEME");
      equalBytes(signed.signature, verify, 8, 128);
      setByte(verify, 8, 0);
      check(signed.signature.at(0) === 0x5a, "TLS13_SIGNATURE_OWNERSHIP");
    } finally { signed.close(); signed.close(); }

    check(certificateVerifyScheme(0x0403)?.keyType === "ec-p256" &&
      certificateVerifyScheme(0x0807)?.hash === "intrinsic" &&
      certificateVerifyScheme(0x0201) === null, "TLS13_SIGNATURE_SCHEME_METADATA");

    const hash = zeroBytes(32);
    try {
      for (let i = 0; i < 32; i++) setByte(hash, i, 1);
      const input = certificateVerifyInput(hash, "server");
      try {
        check(input.length === 130 && input.ascii(64, 97) === "TLS 1.3, server CertificateVerify" &&
          input.at(97) === 0, "RFC9846_SIGNATURE_CONTEXT");
        for (let i = 0; i < 64; i++) check(input.at(i) === 32, "RFC9846_SIGNATURE_PAD");
        for (let i = 98; i < 130; i++) check(input.at(i) === 1, "RFC9846_SIGNATURE_HASH");
        setByte(hash, 0, 9);
        check(input.at(98) === 1, "TLS13_SIGNATURE_INPUT_OWNERSHIP");
      } finally { input.close(); }
      const clientInput = certificateVerifyInput(hash, "client");
      try { check(clientInput.ascii(64, 97) === "TLS 1.3, client CertificateVerify", "RFC9846_CLIENT_CONTEXT"); }
      finally { clientInput.close(); }
    } finally { hash.close(); }

    const shortened = copyBytes(certificate, 0, certificate.length - 1);
    try { reject(() => { const result = parseServerCertificate(shortened); result.close(); }, "TLS13_CERTIFICATE_LENGTH"); }
    finally { shortened.close(); }
    const wrongContext = copyBytes(certificate);
    try { setByte(wrongContext, 4, 1); reject(() => { const result = parseServerCertificate(wrongContext); result.close(); }, "TLS13_CERTIFICATE_CONTEXT"); }
    finally { wrongContext.close(); }
    const emptyChain = fromHex("0b00000400000000");
    try { reject(() => { const result = parseServerCertificate(emptyChain); result.close(); }, "TLS13_CERTIFICATE_LIST"); }
    finally { emptyChain.close(); }
    const tooMany = syntheticChain(5);
    try { reject(() => { const result = parseServerCertificate(tooMany); result.close(); }, "TLS13_CERTIFICATE_CHAIN_LIMIT"); }
    finally { tooMany.close(); }
    const duplicateExtension = fromHex("0b0000120000000e0000013000080005000000050000");
    try { reject(() => { const result = parseServerCertificate(duplicateExtension); result.close(); }, "TLS13_CERTIFICATE_DUPLICATE_EXTENSION"); }
    finally { duplicateExtension.close(); }
    const certificateExtension = fromHex("0b0000110000000d00000130000700050003aabbcc");
    try {
      const extended = parseServerCertificate(certificateExtension);
      try {
        check(extended.entries.length === 1 && extended.entries[0].extensions.length === 1 &&
          extended.entries[0].extensions[0].type === 5, "TLS13_CERTIFICATE_EXTENSION");
        equalBytes(extended.entries[0].extensions[0].data, certificateExtension, 18, 3);
        setByte(certificateExtension, 18, 0);
        check(extended.entries[0].extensions[0].data.at(0) === 0xaa, "TLS13_EXTENSION_OWNERSHIP");
      } finally { extended.close(); }
      setByte(certificateExtension, 17, 4);
      reject(() => { const result = parseServerCertificate(certificateExtension); result.close(); }, "TLS13_CERTIFICATE_EXTENSION");
    } finally { certificateExtension.close(); }
    const overLimit = zeroBytes(TLS13_CERTIFICATE_MESSAGE_LIMIT + 1);
    try { setByte(overLimit, 0, 11); reject(() => { const result = parseServerCertificate(overLimit); result.close(); }, "TLS13_CERTIFICATE_LENGTH"); }
    finally { overLimit.close(); }

    const badScheme = copyBytes(verify);
    try { setByte(badScheme, 4, 2); setByte(badScheme, 5, 1);
      reject(() => { const result = parseServerCertificateVerify(badScheme); result.close(); }, "TLS13_CERTIFICATE_VERIFY_SCHEME");
    } finally { badScheme.close(); }
    const badLength = copyBytes(verify);
    try { setByte(badLength, 7, 127);
      reject(() => { const result = parseServerCertificateVerify(badLength); result.close(); }, "TLS13_CERTIFICATE_VERIFY_LENGTH");
    } finally { badLength.close(); }
    const emptySignature = copyBytes(verify);
    try { setByte(emptySignature, 7, 0);
      reject(() => { const result = parseServerCertificateVerify(emptySignature); result.close(); }, "TLS13_CERTIFICATE_VERIFY_LENGTH");
    } finally { emptySignature.close(); }
    const shortHash = zeroBytes(31);
    try { reject(() => { const result = certificateVerifyInput(shortHash, "server"); result.close(); }, "TLS13_CERTIFICATE_VERIFY_HASH"); }
    finally { shortHash.close(); }
  } finally { certificate.close(); verify.close(); }
  console.log("TLS13_CERTIFICATE_PASS");
}

run();
