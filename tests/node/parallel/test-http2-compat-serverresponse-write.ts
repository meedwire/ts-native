// Port of test/parallel/test-http2-compat-serverresponse-write.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the error is a system error (it has code).
import "native:string";
import type { AddressInfo } from "native:net";
import { mustCall, mustNotCall, hasCrypto, skip } from "../common/index.ts";
if (!hasCrypto)
  skip('missing crypto');
import { createServer, connect } from "native:http2";
import assert from "native:assert";
{
  const server = createServer();
  server.listen(0, mustCall(() => {
    const port = (server.address() as AddressInfo).port;
    const url = `http://localhost:${port}`;
    const client: import("native:http2").ClientHttp2Session = connect(url, mustCall(() => {
      const request: import("native:http2").ClientHttp2Stream = client.request();
      request.resume();
      request.on('end', mustCall());
      request.on('close', mustCall(() => {
        client.close();
      }));
    }));

    server.once('request', mustCall((request, response) => {
      // response.write() returns true
      assert(response.write('muahaha', 'utf8', mustCall()));

      response.stream.close(0, mustCall(() => {
        response.on('error', mustNotCall());

        // response.write() without cb returns error
        response.write('muahaha', mustCall((err) => {
          assert.strictEqual((err as import("native:net").ErrnoException).code, 'ERR_HTTP2_INVALID_STREAM');

          // response.write() with cb returns falsy value
          assert(!response.write('muahaha', mustCall()));

          client.destroy();
          server.close();
        }));
      }));
    }));
  }));
}

{
  // Http2ServerResponse.write ERR_STREAM_WRITE_AFTER_END
  const server = createServer();
  server.listen(0, mustCall(() => {
    const port = (server.address() as AddressInfo).port;
    const url = `http://localhost:${port}`;
    const client: import("native:http2").ClientHttp2Session = connect(url, mustCall(() => {
      const request: import("native:http2").ClientHttp2Stream = client.request();
      request.resume();
      request.on('end', mustCall());
      request.on('close', mustCall(() => {
        client.close();
      }));
    }));

    server.once('request', mustCall((request, response) => {
      response.end();
      response.write('asd', mustCall((err) => {
        assert.strictEqual((err as import("native:net").ErrnoException).code, 'ERR_STREAM_WRITE_AFTER_END');
        client.destroy();
        server.close();
      }));
    }));
  }));
}

{
  const server = createServer();
  server.listen(0, mustCall(() => {
    const port = (server.address() as AddressInfo).port;
    const url = `http://localhost:${port}`;
    const client: import("native:http2").ClientHttp2Session = connect(url, mustCall(() => {
      client.request();
    }));

    server.once('request', mustCall((request, response) => {
      response.destroy();
      assert.strictEqual(response.write('asd', mustNotCall()), false);
      client.destroy();
      server.close();
    }));
  }));
}
