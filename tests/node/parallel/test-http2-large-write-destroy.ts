// Port of test/parallel/test-http2-large-write-destroy.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the upstream's string * 2 is kept (@ts-expect-error).
import { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import * as fixtures from "../common/fixtures.ts";
import http2 from "native:http2";

// This test will result in a crash due to a missed CHECK in C++ or
// a straight-up segfault if the C++ doesn't send RST_STREAM through
// properly when calling destroy.

const content = Buffer.alloc(60000, 0x44);

const server = http2.createSecureServer({
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem')
});
server.on('stream', common.mustCall((stream) => {
  stream.respond({
    'Content-Type': 'application/octet-stream',
    // @ts-expect-error: the upstream multiplies the length's string (ToNumber gives the number back).
    'Content-Length': (content.length.toString() * 2),
    'Vary': 'Accept-Encoding'
  }, { waitForTrailers: true });

  stream.write(content);
  stream.destroy();
}));

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`https://localhost:${(server.address() as AddressInfo).port}`,
                               { rejectUnauthorized: false });

  const req = client.request({ ':path': '/' });
  req.end();
  req.resume(); // Otherwise close won't be emitted if there's pending data.

  req.on('close', common.mustCall(() => {
    client.close();
    server.close();
  }));
}));
