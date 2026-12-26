import { console } from "native:console";
import { constantTimeEqual, copyBytes, fromHex, setByte, zeroBytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto";
import { clientHello, parseServerHello } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls13/hello";
import { negotiatedAlpn } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls13/encrypted-extensions";

function reject(action: () => void, code: string): void {
  let caught = false;
  try { action(); }
  catch (error) {
    if (error instanceof Error && error.message === code) caught = true;
    else throw error;
  }
  if (!caught) throw new Error("TLS13_HELLO_EXPECTED_REJECTION_" + code);
}

function run(): void {
  // RFC 8448 Section 3 ServerHello, including X25519 and supported_versions.
  const message = fromHex("020000560303a6af06a4121860dc5e6e60249cd34c95930c8ac5cb1434dac155772ed3e26928" +
    "00130100002e00330024001d0020c9828876112095fe66762bdbf7c672e156d6cc253b833df1dd69b1b04e751f0f" +
    "002b00020304");
  const emptySession = zeroBytes(0);
  const expectedShare = fromHex("c9828876112095fe66762bdbf7c672e156d6cc253b833df1dd69b1b04e751f0f");
  try {
    const parsed = parseServerHello(message, emptySession);
    try {
      if (!constantTimeEqual(parsed.keyShare, expectedShare) || parsed.random.length !== 32) {
        throw new Error("RFC8448_SERVER_HELLO");
      }
    } finally { parsed.random.close(); parsed.keyShare.close(); }
    const truncated = copyBytes(message, 0, message.length - 1);
    try { reject(() => { const result = parseServerHello(truncated, emptySession); result.random.close(); result.keyShare.close(); }, "TLS13_SERVER_HELLO_LENGTH"); }
    finally { truncated.close(); }
    const wrongVersion = copyBytes(message);
    try {
      setByte(wrongVersion, wrongVersion.length - 1, 3);
      reject(() => { const result = parseServerHello(wrongVersion, emptySession); result.random.close(); result.keyShare.close(); }, "TLS13_VERSION");
    } finally { wrongVersion.close(); }

    const random = zeroBytes(32);
    const clientShare = copyBytes(expectedShare);
    try {
      const encoded = clientHello(random, emptySession, clientShare, "example.com", ["h2", "http/1.1"]);
      try {
        if (encoded.at(0) !== 1 || encoded.length < 100 ||
          encoded.at(1) * 65536 + encoded.at(2) * 256 + encoded.at(3) !== encoded.length - 4) {
          throw new Error("TLS13_CLIENT_HELLO_WIRE");
        }
      } finally { encoded.close(); }
      reject(() => { const bad = clientHello(random, emptySession, clientShare, "example.com", ["h2", "h2"]); bad.close(); }, "TLS13_ALPN_DUPLICATE");
      reject(() => { const bad = clientHello(random, emptySession, clientShare, "bad name", ["h2"]); bad.close(); }, "TLS13_NAME_ASCII");
    } finally { random.close(); clientShare.close(); }
    const encryptedExtensions = fromHex("0800000b0009001000050003026832");
    try {
      if (negotiatedAlpn(encryptedExtensions, ["h2", "http/1.1"]) !== "h2") {
        throw new Error("TLS13_ALPN_SELECTION");
      }
      reject(() => negotiatedAlpn(encryptedExtensions, ["http/1.1"]), "TLS13_ALPN_UNOFFERED");
    } finally { encryptedExtensions.close(); }
  } finally { message.close(); emptySession.close(); expectedShare.close(); }
  console.log("TLS13_HELLO_PASS");
}

run();
