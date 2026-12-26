// Port of test/parallel/test-http2-write-callbacks.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Verifies that write callbacks are called
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";

const server = http2.createServer();

server.on('stream', common.mustCall((stream) => {
  stream.write('abc', common.mustCall(() => {
    stream.end('xyz');
  }));
  let actual = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk: string) => actual += chunk);
  stream.on('end', common.mustCall(() => assert.strictEqual(actual, 'abcxyz')));
}));

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  const req = client.request({ ':method': 'POST' });
  req.write('abc', common.mustCall(() => {
    req.end('xyz');
  }));
  let actual = '';
  req.setEncoding('utf8');
  req.on('data', (chunk: string) => actual += chunk);
  req.on('end', common.mustCall(() => assert.strictEqual(actual, 'abcxyz')));
  req.on('close', common.mustCall(() => {
    client.close();
    server.close();
  }));
}));
