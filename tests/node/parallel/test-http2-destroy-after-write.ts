// Port of test/parallel/test-http2-destroy-after-write.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: a listener's this is its emitter (Node calls it so).
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto) {
  common.skip('missing crypto');
}

import http2 from "native:http2";
import assert from "native:assert";

const server = http2.createServer();

server.on('session', common.mustCall(function(session) {
  session.on('stream', common.mustCall(function(stream) {
    stream.on('end', common.mustCall(function(this: import("native:http2").ServerHttp2Stream) {
      this.respond({
        ':status': 200
      });
      this.write('foo');
      this.destroy();
    }));
    stream.resume();
  }));
}));

server.listen(0, function() {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  const stream = client.request({ ':method': 'POST' });
  stream.on('response', common.mustCall(function(headers) {
    assert.strictEqual(headers[':status'], 200);
  }));
  stream.on('close', common.mustCall(() => {
    client.close();
    server.close();
  }));
  stream.resume();
  stream.end();
});
