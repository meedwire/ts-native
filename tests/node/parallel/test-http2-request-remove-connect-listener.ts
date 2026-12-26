// Port of test/parallel/test-http2-request-remove-connect-listener.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";


const server = http2.createServer();
server.on('stream', common.mustCall((stream) => {
  stream.respond();
  stream.end();
}));

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  const req = client.request();
  client.once('connect', common.mustCall());

  req.on('response', common.mustCall(() => {
    assert.strictEqual(client.listenerCount('connect'), 0);
  }));
  req.on('close', common.mustCall(() => {
    server.close();
    client.close();
  }));
}));
