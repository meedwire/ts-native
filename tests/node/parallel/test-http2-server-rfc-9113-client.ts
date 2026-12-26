// Port of test/parallel/test-http2-server-rfc-9113-client.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";
const body =
  '<html><head></head><body><h1>this is some data</h2></body></html>';

const server = http2.createServer((req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) => {
  res.setHeader('foobar', 'baz ');
  res.setHeader('X-POWERED-BY', 'node-test\t');
  res.setHeader('x-h2-header', '\tconnection-test');
  res.setHeader('x-h2-header-2', ' connection-test');
  res.setHeader('x-h2-header-3', 'connection-test ');
  res.end(body);
});

const server2 = http2.createServer((req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) => {
  res.setHeader('foobar', 'baz ');
  res.setHeader('X-POWERED-BY', 'node-test\t');
  res.setHeader('x-h2-header', '\tconnection-test');
  res.setHeader('x-h2-header-2', ' connection-test');
  res.setHeader('x-h2-header-3', 'connection-test ');
  res.end(body);
});

server.listen(0, common.mustCall(() => {
  server2.listen(0, common.mustCall(() => {
    const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
    const client2 = http2.connect(`http://localhost:${(server2.address() as AddressInfo).port}`, { strictFieldWhitespaceValidation: false });
    const headers = { ':path': '/' };
    const req = client.request(headers);

    req.setEncoding('utf8');
    req.on('response', common.mustCall(function(headers) {
      assert.strictEqual(headers.foobar, undefined);
      assert.strictEqual(headers['x-powered-by'], undefined);
      assert.strictEqual(headers['x-powered-by'], undefined);
      assert.strictEqual(headers['x-h2-header'], undefined);
      assert.strictEqual(headers['x-h2-header-2'], undefined);
      assert.strictEqual(headers['x-h2-header-3'], undefined);
    }));

    let data = '';
    req.on('data', (d: string) => data += d);
    req.on('end', () => {
      assert.strictEqual(body, data);
      client.close();
      client.on('close', common.mustCall(() => {
        server.close();
      }));

      const req2 = client2.request(headers);
      let data2 = '';
      req2.setEncoding('utf8');
      req2.on('response', common.mustCall(function(headers) {
        assert.strictEqual(headers.foobar, 'baz ');
        assert.strictEqual(headers['x-powered-by'], 'node-test\t');
        assert.strictEqual(headers['x-h2-header'], '\tconnection-test');
        assert.strictEqual(headers['x-h2-header-2'], ' connection-test');
        assert.strictEqual(headers['x-h2-header-3'], 'connection-test ');
      }));
      req2.on('data', (d: string) => data2 += d);
      req2.on('end', () => {
        assert.strictEqual(body, data2);
        client2.close();
        client2.on('close', common.mustCall(() => {
          server2.close();
        }));
      });
      req2.end();
    });

    req.end();
  }));
}));

server.on('error', common.mustNotCall());
