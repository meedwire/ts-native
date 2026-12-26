// Port of test/parallel/test-http2-max-session-memory-leak.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import http2 from "native:http2";

// Regression test for https://github.com/nodejs/node/issues/27416.
// Check that received data is accounted for correctly in the maxSessionMemory
// mechanism.

const bodyLength = 8192;
const maxSessionMemory = 1;  // 1 MiB
const requestCount = 1000;

const server = http2.createServer({ maxSessionMemory });
server.on('stream', (stream) => {
  stream.respond();
  stream.end();
});

server.listen(common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`, {
    maxSessionMemory
  });

  function request() {
    return new Promise((resolve, reject) => {
      const stream = client.request({
        ':method': 'POST',
        'content-length': bodyLength
      });
      stream.on('error', reject);
      stream.on('response', resolve);
      stream.end('a'.repeat(bodyLength));
    });
  }

  (async () => {
    for (let i = 0; i < requestCount; i++) {
      await request();
    }

    client.close();
    server.close();
  })().then(common.mustCall());
}));
