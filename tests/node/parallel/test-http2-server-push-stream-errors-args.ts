// Port of test/parallel/test-http2-server-push-stream-errors-args.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: an invalid callback is passed on purpose (@ts-expect-error).
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";

// Check that pushStream handles being passed wrong arguments
// in the expected manner

const server = http2.createServer();
server.on('stream', common.mustCall((stream, headers) => {
  const port = (server.address() as AddressInfo).port;

  // Must receive a callback (function)
  assert.throws(
    () => stream.pushStream({
      ':scheme': 'http',
      ':path': '/foobar',
      ':authority': `localhost:${port}`,
    // @ts-expect-error: a non-function callback on purpose (ERR_INVALID_ARG_TYPE).
    }, {}, 'callback'),
    {
      code: 'ERR_INVALID_ARG_TYPE',
    }
  );

  // Must validate headers
  assert.throws(
    () => stream.pushStream({ 'connection': 'test' }, {}, () => {}),
    {
      code: 'ERR_HTTP2_INVALID_CONNECTION_HEADERS',
      name: 'TypeError',
      message: 'HTTP/1 Connection specific headers are forbidden: "connection"'
    }
  );

  stream.end('test');
}));

server.listen(0, common.mustCall(() => {
  const port = (server.address() as AddressInfo).port;
  const headers = { ':path': '/' };
  const client = http2.connect(`http://localhost:${port}`);
  const req = client.request(headers);
  req.setEncoding('utf8');

  let data = '';
  req.on('data', common.mustCall((d: string) => data += d));
  req.on('end', common.mustCall(() => {
    assert.strictEqual(data, 'test');
    server.close();
    client.close();
  }));
  req.end();
}));
