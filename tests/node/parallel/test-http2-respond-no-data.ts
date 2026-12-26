// Port of test/parallel/test-http2-respond-no-data.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import http2 from "native:http2";
import assert from "native:assert";

const server = http2.createServer();

// Check that stream ends immediately after respond on :status 204, 205 & 304

const status = [204, 205, 304];

server.on('stream', common.mustCall((stream) => {
  stream.on('close', common.mustCall(() => {
    assert.strictEqual(stream.destroyed, true);
  }));
  stream.respond({ ':status': status.shift() });
}, 3));

server.listen(0, common.mustCall(makeRequest));

function makeRequest() {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  const req = client.request();
  req.resume();

  req.on('end', common.mustCall(() => {
    client.close();

    if (!status.length) {
      server.close();
    } else {
      makeRequest();
    }
  }));
  req.end();
}
