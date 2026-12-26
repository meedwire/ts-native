// Port of test/parallel/test-http2-compat-aborted.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import h2 from "native:http2";
import assert from "native:assert";


const server = h2.createServer(common.mustCall(function(req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) {
  req.on('aborted', common.mustCall(function(this: IncomingMessage) {
    assert.strictEqual(this.aborted, true);
    assert.strictEqual(this.complete, true);
  }));
  assert.strictEqual(req.aborted, false);
  assert.strictEqual(req.complete, false);
  res.write('hello');
  server.close();
}));

server.listen(0, common.mustCall(function() {
  const url = `http://localhost:${(server.address() as AddressInfo).port}`;
  const client = h2.connect(url, common.mustCall(() => {
    const request = client.request();
    request.on('data', common.mustCall((chunk) => {
      client.destroy();
    }));
  }));
}));
