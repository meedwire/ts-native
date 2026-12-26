// Port of test/parallel/test-http2-server-errors.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: an uncaughtException listener receives the thrown Error.
import process from "native:process";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import h2 from "native:http2";

// Errors should not be reported both in Http2ServerRequest
// and Http2ServerResponse

{
  let expected: Error | null = null;

  const server = h2.createServer();

  server.on('stream', common.mustCall(function(stream) {
    stream.on('error', common.mustCall(function(err) {
      assert.strictEqual(err, expected);
    }));

    stream.resume();
    stream.write('hello');

    expected = new Error('kaboom');
    stream.destroy(expected);
    server.close();
  }));

  server.listen(0, common.mustCall(function() {
    const port = (server.address() as AddressInfo).port;

    const url = `http://localhost:${port}`;
    const client: h2.ClientHttp2Session = h2.connect(url, common.mustCall(function() {
      const headers = {
        ':path': '/foobar',
        ':method': 'GET',
        ':scheme': 'http',
        ':authority': `localhost:${port}`,
      };
      const request: h2.ClientHttp2Stream = client.request(headers);
      request.on('data', common.mustCall(function(chunk) {
        // Cause an error on the server side
        client.destroy();
      }));
      request.end();
    }));
  }));
}

{
  let expected = null;

  const server = h2.createServer();

  process.on('uncaughtException', common.mustCall(function(err: Error) {
    assert.strictEqual(err.message, 'kaboom no handler');
  }));

  server.on('stream', common.mustCall(function(stream) {
    // There is no 'error'  handler, and this will crash
    stream.write('hello');
    stream.resume();

    expected = new Error('kaboom no handler');
    stream.destroy(expected);
    server.close();
  }));

  server.listen(0, common.mustCall(function() {
    const port = (server.address() as AddressInfo).port;

    const url = `http://localhost:${port}`;
    const client: h2.ClientHttp2Session = h2.connect(url, common.mustCall(function() {
      const headers = {
        ':path': '/foobar',
        ':method': 'GET',
        ':scheme': 'http',
        ':authority': `localhost:${port}`,
      };
      const request: h2.ClientHttp2Stream = client.request(headers);
      request.on('data', common.mustCall(function(chunk) {
        // Cause an error on the server side
        client.destroy();
      }));
      request.end();
    }));
  }));
}
