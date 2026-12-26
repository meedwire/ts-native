// native:tls: Node's default versions, the renegotiation limits and
// convertALPNProtocols (the ALPN wire list, a copy of a Uint8Array, and the
// error for a name over 255 bytes). Compared with Node.
import tls from "native:tls";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import "native:string";

console.log("versions " + tls.DEFAULT_MIN_VERSION + " " + tls.DEFAULT_MAX_VERSION);
console.log("reneg " + tls.CLIENT_RENEG_LIMIT + " " + tls.CLIENT_RENEG_WINDOW);

const out: { ALPNProtocols?: Buffer } = {};
tls.convertALPNProtocols(["h2", "http/1.1"], out);
console.log("alpn " + (out.ALPNProtocols !== undefined ? out.ALPNProtocols.toString("hex") : "none"));

const source = Buffer.from([2, 104, 50]);
const copied: { ALPNProtocols?: Buffer } = {};
tls.convertALPNProtocols(source, copied);
source[1] = 0;
console.log("copy " + (copied.ALPNProtocols !== undefined ? copied.ALPNProtocols.toString("hex") : "none"));

try {
  tls.convertALPNProtocols(["x".repeat(256)], {});
  console.log("long: no error");
} catch (error) {
  if (error instanceof RangeError) console.log("long " + (error as RangeError & { code?: string }).code + " " + error.message);
}
