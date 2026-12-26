// Port of test/parallel/test-http2-status-code.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";

const codes = [ 200, 202, 300, 400, 404, 451, 500 ];
let test = 0;

const server = http2.createServer();

server.on('stream', common.mustCall((stream) => {
  const status = codes[test++];
  stream.respond({ ':status': status }, { endStream: true });
}, 7));

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);

  let remaining = codes.length;
  function maybeClose() {
    if (--remaining === 0) {
      client.close();
      server.close();
    }
  }

  function doTest(expected: number) {
    const req = client.request();
    req.on('response', common.mustCall((headers) => {
      assert.strictEqual(headers[':status'], expected);
    }));
    req.resume();
    req.on('end', common.mustCall(maybeClose));
  }

  for (let n = 0; n < codes.length; n++)
    doTest(codes[n]);
}));
