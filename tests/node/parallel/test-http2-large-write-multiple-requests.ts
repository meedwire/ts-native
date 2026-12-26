// Port of test/parallel/test-http2-large-write-multiple-requests.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { console } from "native:console";
import { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

// This tests that the http2 server sends data early when it accumulates
// enough from ongoing requests to avoid DoS as mitigation for
// CVE-2019-9517 and CVE-2019-9511.
// Added by https://github.com/nodejs/node/commit/8a4a193
import * as fixtures from "../common/fixtures.ts";
import assert from "native:assert";
import http2 from "native:http2";

const content = fixtures.readSync('person-large.jpg');

const server = http2.createServer({
  maxSessionMemory: 1000
});
let streamCount = 0;
server.on('stream', (stream, headers) => {
  stream.respond({
    'content-type': 'image/jpeg',
    ':status': 200
  });
  stream.end(content);
  console.log('server sends content', ++streamCount);
});

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}/`);

  let endCount = 0;
  let finished = 0;
  for (let i = 0; i < 100; i++) {
    const req = client.request({ ':path': '/' }).end();
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    req.on('end', common.mustCall(() => {
      console.log('client receives content', ++endCount);
      assert.deepStrictEqual(Buffer.concat(chunks), content);

      if (++finished === 100) {
        client.close();
        server.close();
      }
    }));
    req.on('error', (e: unknown) => {
      console.log('client error', e);
    });
  }
}));
