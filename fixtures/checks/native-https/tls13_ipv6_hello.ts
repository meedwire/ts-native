import { console } from "native:console";
import { Bytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import { clientHello } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls13/hello";
import { isIpAddressLiteral } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/x509";

function hasSni(message: Bytes): boolean {
  const sessionLength = message.at(38);
  let offset = 39 + sessionLength;
  const suiteLength = message.at(offset) * 256 + message.at(offset + 1);
  offset += 2 + suiteLength;
  const compressionLength = message.at(offset);
  offset += 1 + compressionLength;
  const extensionLength = message.at(offset) * 256 + message.at(offset + 1);
  offset += 2;
  const end = offset + extensionLength;
  if (end !== message.length) throw new Error("TLS13_IPV6_HELLO_LENGTH");
  while (offset < end) {
    const type = message.at(offset) * 256 + message.at(offset + 1);
    const length = message.at(offset + 2) * 256 + message.at(offset + 3);
    offset += 4 + length;
    if (offset > end) throw new Error("TLS13_IPV6_HELLO_EXTENSION");
    if (type === 0) return true;
  }
  return false;
}

const random = new Bytes(32);
const session = new Bytes(1);
const share = new Bytes(32);
try {
  for (let i = 0; i < 32; i++) { random.push(i); share.push(i + 1); }
  if (!isIpAddressLiteral("::1") || !isIpAddressLiteral("[::1]") ||
      !isIpAddressLiteral("127.0.0.1") || isIpAddressLiteral("localhost") ||
      isIpAddressLiteral("2001::db8::1")) throw new Error("TLS13_IP_LITERAL_CLASSIFY");
  for (const address of ["::1", "[::1]", "127.0.0.1"]) {
    const message = clientHello(random, session, share, address, ["http/1.1"]);
    try { if (hasSni(message)) throw new Error("TLS13_IP_SNI_PRESENT"); }
    finally { message.close(); }
  }
  const dns = clientHello(random, session, share, "localhost", ["http/1.1"]);
  try { if (!hasSni(dns)) throw new Error("TLS13_DNS_SNI_MISSING"); }
  finally { dns.close(); }
  console.log("TLS13_IPV6_HELLO_PASS");
} finally { random.close(); session.close(); share.close(); }
