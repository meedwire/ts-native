// Port of test/parallel/test-http2-compat-serverrequest-pause.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import { setTimeout } from "native:timers";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import h2 from "native:http2";

// Check that pause & resume work as expected with Http2ServerRequest

const testStr = 'Request Body from Client';

const server = h2.createServer();

server.on('request', common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  let data = '';
  req.pause();
  req.setEncoding('utf8');
  req.on('data', common.mustCall((chunk: string) => (data += chunk)));
  setTimeout(common.mustCall(() => {
    assert.strictEqual(data, '');
    req.resume();
  }), common.platformTimeout(100));
  req.on('end', common.mustCall(() => {
    assert.strictEqual(data, testStr);
    res.end();
  }));

  // Shouldn't throw if underlying Http2Stream no longer exists
  res.on('finish', common.mustCall(() => process.nextTick(() => {
    req.pause();
    req.resume();
  })));
}));

server.listen(0, common.mustCall(() => {
  const port = (server.address() as AddressInfo).port;

  const client = h2.connect(`http://localhost:${port}`);
  const request = client.request({
    ':path': '/foobar',
    ':method': 'POST',
    ':scheme': 'http',
    ':authority': `localhost:${port}`
  });
  request.resume();
  request.end(testStr);
  request.on('end', common.mustCall(function() {
    client.close();
    server.close();
  }));
}));
