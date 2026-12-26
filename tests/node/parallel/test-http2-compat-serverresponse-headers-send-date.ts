// Port of test/parallel/test-http2-compat-serverresponse-headers-send-date.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto) { common.skip('missing crypto'); }
import assert from "native:assert";
import http2 from "native:http2";

const server = http2.createServer(common.mustCall((request, response) => {
  response.sendDate = false;
  response.writeHead(200);
  response.end();
}));

server.listen(0, common.mustCall(() => {
  const session = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  const req = session.request();

  req.on('response', common.mustCall((headers, flags) => {
    assert.strictEqual('Date' in headers, false);
    assert.strictEqual('date' in headers, false);
  }));

  req.on('end', common.mustCall(() => {
    session.close();
    server.close();
  }));
}));
