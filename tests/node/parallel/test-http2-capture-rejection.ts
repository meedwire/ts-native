// Port of test/parallel/test-http2-capture-rejection.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the error is a system error (it has code).
// Typed: server.address() is an AddressInfo once listening.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import events from "native:events";
import { createServer, connect } from "native:http2";

events.captureRejections = true;

{
  // Test error thrown in the server 'stream' event,
  // after a respond()

  const server = createServer();
  server.on('stream', common.mustCall(async (stream) => {
    server.close();

    stream.respond({ ':status': 200 });

    const _err = new Error('kaboom');
    stream.on('error', common.mustCall((err) => {
      assert.strictEqual(err, _err);
    }));
    throw _err;
  }));

  server.listen(0, common.mustCall(() => {
    const { port } = server.address() as import("native:net").AddressInfo;
    const session = connect(`http://localhost:${port}`);

    const req = session.request();

    req.on('error', common.mustCall((err) => {
      assert.strictEqual((err as import("native:net").ErrnoException).code, 'ERR_HTTP2_STREAM_ERROR');
    }));

    req.on('close', common.mustCall(() => {
      session.close();
    }));
  }));
}

{
  // Test error thrown in the server 'stream' event,
  // before a respond().

  const server = createServer();
  server.on('stream', common.mustCall(async (stream) => {
    server.close();

    stream.on('error', common.mustNotCall());

    throw new Error('kaboom');
  }));

  server.listen(0, common.mustCall(() => {
    const { port } = server.address() as import("native:net").AddressInfo;
    const session = connect(`http://localhost:${port}`);

    const req = session.request();

    req.on('response', common.mustCall((headers) => {
      assert.strictEqual(headers[':status'], 500);
    }));

    req.on('close', common.mustCall(() => {
      session.close();
    }));
  }));
}

{
  // Test error thrown in 'request' event

  const server: import("native:http2").Http2Server = createServer(common.mustCall(async (req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) => {
    server.close();
    res.setHeader('content-type', 'application/json');
    const _err = new Error('kaboom');
    throw _err;
  }));

  server.listen(0, common.mustCall(() => {
    const { port } = server.address() as import("native:net").AddressInfo;
    const session = connect(`http://localhost:${port}`);

    const req = session.request();

    req.on('response', common.mustCall((headers) => {
      assert.strictEqual(headers[':status'], 500);
      assert.strictEqual(Object.hasOwn(headers, 'content-type'), false);
    }));

    req.on('close', common.mustCall(() => {
      session.close();
    }));

    req.resume();
  }));
}

{
  // Test error thrown in the client 'stream' event

  const server = createServer();
  server.on('stream', common.mustCall(async (stream) => {
    const { port } = server.address() as import("native:net").AddressInfo;

    server.close();

    stream.pushStream({
      ':scheme': 'http',
      ':path': '/foobar',
      ':authority': `localhost:${port}`,
    }, common.mustCall((err, push) => {
      push.respond({
        'content-type': 'text/html',
        ':status': 200
      });
      push.end('pushed by the server');

      stream.end('test');
    }));

    stream.respond({
      ':status': 200
    });
  }));

  server.listen(0, common.mustCall(() => {
    const { port } = server.address() as import("native:net").AddressInfo;
    const session = connect(`http://localhost:${port}`);

    const req = session.request();
    req.resume();

    session.on('stream', common.mustCall(async (stream) => {
      session.close();

      const _err = new Error('kaboom');
      stream.on('error', common.mustCall((err) => {
        assert.strictEqual(err, _err);
      }));
      throw _err;
    }));

    req.end();
  }));
}
