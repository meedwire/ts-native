import { console } from "native:console";
import { Bytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import { constantTimeEqual, fromHex, wipe, zeroBytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto";
import { X509_RSA_DER_HEX } from "./x509_vectors";
import { clientHello, parseServerHello } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls13/hello";
import { negotiatedAlpn } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls13/encrypted-extensions";
import { parseServerCertificate, parseServerCertificateVerify } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls13/certificate";
import { encryptedExtensions, parseClientHello, serverCertificate, serverCertificateVerify, serverHello } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls13/server-handshake";

function requireValue(ok: boolean, name: string): void { if (!ok) throw new Error("TLS13_SERVER_HANDSHAKE_" + name); }

function run(): void {
  const random = zeroBytes(32);
  const session = fromHex("01020304");
  const clientKey = fromHex("8f40c5adb68f25624ae5b214ea767a6e9c7c3a9d1c5a2eb6fedcd1e8c7a5c662");
  const serverKey = fromHex("0b0c0d0e0f101112131415161718191a1b1c1d1e1f202122232425262728292a");
  const der = fromHex(X509_RSA_DER_HEX);
  const signature = fromHex("01020304");
  try {
    const clientMessage = clientHello(random, session, clientKey, "localhost", ["h2", "http/1.1"]);
    try {
      const parsed = parseClientHello(clientMessage, ["http/1.1", "h2"]);
      try {
        requireValue(parsed.serverName === "localhost" && parsed.protocol === "http/1.1", "CLIENT_FIELDS");
        requireValue(constantTimeEqual(parsed.sessionId, session) && constantTimeEqual(parsed.keyShare, clientKey), "CLIENT_BYTES");
        const serverMessage = serverHello(random, parsed.sessionId, serverKey);
        try {
          const echoed = parseServerHello(serverMessage, session);
          try { requireValue(constantTimeEqual(echoed.keyShare, serverKey), "SERVER_KEY"); }
          finally { echoed.random.close(); echoed.keyShare.close(); }
        } finally { serverMessage.close(); }
      } finally { parsed.random.close(); parsed.sessionId.close(); parsed.keyShare.close(); }
    } finally { clientMessage.close(); }

    const ee = encryptedExtensions("h2");
    try { requireValue(negotiatedAlpn(ee, ["h2", "http/1.1"]) === "h2", "ALPN"); }
    finally { ee.close(); }
    const certMessage = serverCertificate(der);
    try {
      const parsed = parseServerCertificate(certMessage);
      try { requireValue(parsed.entries.length === 1 && constantTimeEqual(parsed.entries[0].der, der), "CERTIFICATE"); }
      finally { parsed.close(); }
    } finally { certMessage.close(); }
    const verifyMessage = serverCertificateVerify(signature);
    try {
      const parsed = parseServerCertificateVerify(verifyMessage);
      try { requireValue(parsed.scheme.code === 0x0804 && constantTimeEqual(parsed.signature, signature), "VERIFY"); }
      finally { parsed.close(); }
    } finally { verifyMessage.close(); }

    const truncated = new Bytes(2);
    try {
      truncated.push(1); truncated.push(0);
      let rejected = false;
      try { parseClientHello(truncated, ["http/1.1"]); }
      catch (error) {
        if (error instanceof Error && error.message === "TLS13_CLIENT_HELLO_LENGTH") rejected = true;
        else throw error;
      }
      requireValue(rejected, "TRUNCATION");
    } finally { truncated.close(); }
    console.log("TLS13_SERVER_HANDSHAKE_PASS");
  } finally { wipe(random); session.close(); clientKey.close(); serverKey.close(); der.close(); signature.close(); }
}

run();
