// Port of test/parallel/test-http2-removed-header-stays-removed.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto) { common.skip('missing crypto'); }
import assert from "native:assert";
import http2 from "native:http2";

const server = http2.createServer(common.mustCall((request, response) => {
  response.setHeader('date', 'snacks o clock');
  response.end();
}));

server.listen(0, common.mustCall(() => {
  const session = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  const req = session.request();
  req.on('response', (headers, flags) => {
    assert.strictEqual(headers.date, 'snacks o clock');
  });
  req.on('end', () => {
    session.close();
    server.close();
  });
}));
