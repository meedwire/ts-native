// Port of test/parallel/test-http2-compat-serverrequest-end.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import h2 from "native:http2";

// Http2ServerRequest should always end readable stream
// even on GET requests with no body

const server = h2.createServer();
server.listen(0, common.mustCall(function() {
  const port = (server.address() as AddressInfo).port;
  server.once('request', common.mustCall(function(request, response) {
    assert.strictEqual(request.complete, false);
    request.on('data', () => {});
    request.on('end', common.mustCall(() => {
      assert.strictEqual(request.complete, true);
      response.on('finish', common.mustCall(function() {
        // The following tests edge cases on request socket
        // right after finished fires but before backing
        // Http2Stream is destroyed
        assert.strictEqual(request.socket.readable, request.stream.readable);
        assert.strictEqual(request.socket.readable, false);

        server.close();
      }));
      assert.strictEqual(response.end(), response);
    }));
  }));

  const url = `http://localhost:${port}`;
  const client = h2.connect(url, common.mustCall(() => {
    const request = client.request();
    request.resume();
    request.on('end', common.mustCall(() => {
      client.close();
    }));
  }));
}));
