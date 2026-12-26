// Port of test/parallel/test-http2-large-write-close.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the upstream's string * 2 is kept (@ts-expect-error).
import { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import * as fixtures from "../common/fixtures.ts";
import http2 from "native:http2";

const content = Buffer.alloc(1e5, 0x44);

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
  });

  stream.write(content);
  stream.write(content);
  stream.end();
  stream.close();
}));

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`https://localhost:${(server.address() as AddressInfo).port}`,
                               { rejectUnauthorized: false });

  const req = client.request({ ':path': '/' });
  req.end();

  let receivedBufferLength = 0;
  req.on('data', common.mustCallAtLeast((buf) => {
    receivedBufferLength += buf.length;
  }, 1));
  req.on('close', common.mustCall(() => {
    assert.strictEqual(receivedBufferLength, content.length * 2);
    client.close();
    server.close();
  }));
}));
