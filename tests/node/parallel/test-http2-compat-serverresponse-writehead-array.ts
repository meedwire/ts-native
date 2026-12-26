// Port of test/parallel/test-http2-compat-serverresponse-writehead-array.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: the caught value's code is read through common.errorCode (catch gives unknown).
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";

// Http2ServerResponse.writeHead should support arrays and nested arrays

{
  const server = http2.createServer();
  server.listen(0, common.mustCall(() => {
    const port = (server.address() as AddressInfo).port;

    server.once('request', common.mustCall((request, response) => {
      const returnVal = response.writeHead(200, [
        ['foo', 'bar'],
        ['foo', 'baz'],
        ['ABC', 123],
      ]);
      assert.strictEqual(returnVal, response);
      response.end(common.mustCall(() => { server.close(); }));
    }));

    const client: http2.ClientHttp2Session = http2.connect(`http://localhost:${port}`, common.mustCall(() => {
      const request: http2.ClientHttp2Stream = client.request();

      request.on('response', common.mustCall((headers) => {
        assert.strictEqual(headers.foo, 'bar, baz');
        assert.strictEqual(headers.abc, '123');
        assert.strictEqual(headers[':status'], 200);
      }, 1));
      request.on('end', common.mustCall(() => {
        client.close();
      }));
      request.end();
      request.resume();
    }));
  }));
}

{
  const server = http2.createServer();
  server.listen(0, common.mustCall(() => {
    const port = (server.address() as AddressInfo).port;

    server.once('request', common.mustCall((request, response) => {
      const returnVal = response.writeHead(200, ['foo', 'bar', 'foo', 'baz', 'ABC', 123]);
      assert.strictEqual(returnVal, response);
      response.end(common.mustCall(() => { server.close(); }));
    }));

    const client: http2.ClientHttp2Session = http2.connect(`http://localhost:${port}`, common.mustCall(() => {
      const request: http2.ClientHttp2Stream = client.request();

      request.on('response', common.mustCall((headers) => {
        assert.strictEqual(headers.foo, 'bar, baz');
        assert.strictEqual(headers.abc, '123');
        assert.strictEqual(headers[':status'], 200);
      }, 1));
      request.on('end', common.mustCall(() => {
        client.close();
      }));
      request.end();
      request.resume();
    }));
  }));
}

{
  const server = http2.createServer();
  server.listen(0, common.mustCall(() => {
    const port = (server.address() as AddressInfo).port;

    server.once('request', common.mustCall((request, response) => {
      try {
        response.writeHead(200, ['foo', 'bar', 'ABC', 123, 'extra']);
      } catch (err) {
        assert.strictEqual(common.errorCode(err), 'ERR_INVALID_ARG_VALUE');
      }

      response.end(common.mustCall(() => { server.close(); }));
    }));

    const client: http2.ClientHttp2Session = http2.connect(`http://localhost:${port}`, common.mustCall(() => {
      const request: http2.ClientHttp2Stream = client.request();

      request.on('end', common.mustCall(() => {
        client.close();
      }));
      request.end();
      request.resume();
    }));
  }));
}
