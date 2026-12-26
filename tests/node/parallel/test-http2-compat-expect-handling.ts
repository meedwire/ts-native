// Port of test/parallel/test-http2-compat-expect-handling.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";

const expectValue = 'meoww';

const server = http2.createServer(common.mustNotCall());

server.once('checkExpectation', common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  assert.strictEqual(req.headers.expect, expectValue);
  res.statusCode = 417;
  res.end();
}));

server.listen(0, common.mustCall(() => nextTest(2)));

function nextTest(testsToRun: number) {
  if (!testsToRun) {
    return server.close();
  }

  const port = (server.address() as AddressInfo).port;
  const client = http2.connect(`http://localhost:${port}`);
  const req = client.request({
    ':path': '/',
    ':method': 'GET',
    ':scheme': 'http',
    ':authority': `localhost:${port}`,
    'expect': expectValue
  });

  req.on('response', common.mustCall((headers) => {
    assert.strictEqual(headers[':status'], 417);
    req.resume();
  }));

  req.on('end', common.mustCall(() => {
    client.close();
    nextTest(testsToRun - 1);
  }));
}
