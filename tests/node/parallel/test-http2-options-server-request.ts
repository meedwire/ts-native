// Port of test/parallel/test-http2-options-server-request.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: the req callback parameter is annotated with the subclass the server option creates (Node leaves it untyped).
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import h2 from "native:http2";

class MyServerRequest extends h2.Http2ServerRequest {
  getUserAgent() {
    return this.headers['user-agent'] || 'unknown';
  }
}

const server = h2.createServer({
  Http2ServerRequest: MyServerRequest
}, (req: MyServerRequest, res: import("native:http2").Http2ServerResponse) => {
  assert.strictEqual(req.getUserAgent(), 'node-test');

  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end();
});
server.listen(0);

server.on('listening', common.mustCall(() => {

  const client = h2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  const req = client.request({
    ':path': '/',
    'User-Agent': 'node-test'
  });

  req.on('response', common.mustCall());

  req.resume();
  req.on('end', common.mustCall(() => {
    server.close();
    client.destroy();
  }));
}));
