// Port of test/parallel/test-http2-connect-method-extended.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";

const settings = { enableConnectProtocol: true };
const server = http2.createServer({ settings });
server.on('stream', common.mustCall((stream, headers) => {
  assert.strictEqual(headers[':method'], 'CONNECT');
  assert.strictEqual(headers[':scheme'], 'http');
  assert.strictEqual(headers[':protocol'], 'foo');
  assert.strictEqual(headers[':authority'],
                     `localhost:${(server.address() as AddressInfo).port}`);
  assert.strictEqual(headers[':path'], '/');
  stream.respond();
  stream.end('ok');
}));

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  client.on('remoteSettings', common.mustCall((settings) => {
    assert(settings.enableConnectProtocol);
    const req = client.request({
      ':method': 'CONNECT',
      ':protocol': 'foo'
    });
    req.resume();
    req.on('end', common.mustCall());
    req.on('close', common.mustCall(() => {
      assert.strictEqual(req.rstCode, 0);
      server.close();
      client.close();
    }));
    req.end();
  }));
}));
