// Port of test/parallel/test-http2-compat-method-connect.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";

const server = http2.createServer(common.mustNotCall());

server.listen(0, common.mustCall(() => testMethodConnect(2)));

server.once('connect', common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  assert.strictEqual(req.headers[':method'], 'CONNECT');
  res.statusCode = 405;
  res.end();
}));

function testMethodConnect(testsToRun: number) {
  if (!testsToRun) {
    return server.close();
  }

  const port = (server.address() as AddressInfo).port;
  const client = http2.connect(`http://localhost:${port}`);
  const req = client.request({
    ':method': 'CONNECT',
    ':authority': `localhost:${port}`
  });

  req.on('response', common.mustCall((headers) => {
    assert.strictEqual(headers[':status'], 405);
  }));
  req.resume();
  req.on('end', common.mustCall(() => {
    client.close();
    testMethodConnect(testsToRun - 1);
  }));
  req.end();
}
