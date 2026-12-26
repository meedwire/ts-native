// Port of test/parallel/test-http2-compat-serverresponse-drain.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import h2 from "native:http2";

// Check that drain event is passed from Http2Stream

const testString = 'tests';

const server = h2.createServer();

server.on('request', common.mustCall((req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) => {
  res.stream._writableState.highWaterMark = testString.length;
  assert.strictEqual(res.write(testString), false);
  res.on('drain', common.mustCall(() => res.end(testString)));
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
  request.end();

  let data = '';
  request.setEncoding('utf8');
  request.on('data', (chunk: string) => (data += chunk));

  request.on('end', common.mustCall(function() {
    assert.strictEqual(data, testString.repeat(2));
    client.close();
    server.close();
  }));
}));
