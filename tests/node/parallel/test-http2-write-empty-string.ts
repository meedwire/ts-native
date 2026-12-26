// Port of test/parallel/test-http2-write-empty-string.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: a listener's this is its emitter (Node calls it so).
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";

const server = http2.createServer(function(this: import("native:http2").Http2Server, request, response) {
  response.writeHead(200, { 'Content-Type': 'text/plain' });
  response.write('1\n');
  response.write('');
  response.write('2\n');
  response.write('');
  response.end('3\n');

  this.close();
});

server.listen(0, common.mustCall(function(this: import("native:net").Server) {
  const client = http2.connect(`http://localhost:${(this.address() as AddressInfo).port}`);
  const headers = { ':path': '/' };
  const req = client.request(headers).setEncoding('ascii');

  let res = '';

  req.on('response', common.mustCall(function(headers) {
    assert.strictEqual(headers[':status'], 200);
  }));

  req.on('data', (chunk: string) => {
    res += chunk;
  });

  req.on('end', common.mustCall(function() {
    assert.strictEqual(res, '1\n2\n3\n');
    client.close();
  }));

  req.end();
}));
