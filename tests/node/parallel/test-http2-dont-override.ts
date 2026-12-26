// Port of test/parallel/test-http2-dont-override.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";

const options = {};

const server = http2.createServer(options);

// Options are defaulted but the options are not modified
assert.deepStrictEqual(Object.keys(options), []);

server.on('stream', common.mustCall((stream) => {
  const headers = {};
  const options = {};
  stream.respond(headers, options);

  // The headers are defaulted but the original object is not modified
  assert.deepStrictEqual(Object.keys(headers), []);

  // Options are defaulted but the original object is not modified
  assert.deepStrictEqual(Object.keys(options), []);

  stream.end();
}));

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);

  const headers = {};
  const options = {};

  const req = client.request(headers, options);

  // The headers are defaulted but the original object is not modified
  assert.deepStrictEqual(Object.keys(headers), []);

  // Options are defaulted but the original object is not modified
  assert.deepStrictEqual(Object.keys(options), []);

  req.resume();
  req.on('end', common.mustCall(() => {
    server.close();
    client.close();
  }));
}));
