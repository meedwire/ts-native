// Port of test/parallel/test-http-server-capture-rejections.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import events from "native:events";
import { createServer, request } from "native:http";
import assert from "native:assert";

events.captureRejections = true;

{
  const server = createServer(common.mustCall(async (req: IncomingMessage, res: ServerResponse) => {
    // We will test that this header is cleaned up before forwarding.
    res.setHeader('content-type', 'application/json');
    throw new Error('kaboom');
  }));

  server.listen(0, common.mustCall(() => {
    const req = request({
      method: 'GET',
      host: (server.address() as AddressInfo & { host?: string }).host,
      port: (server.address() as AddressInfo).port
    });

    req.end();

    req.on('response', common.mustCall((res: IncomingMessage) => {
      assert.strictEqual(res.statusCode, 500);
      assert.strictEqual(Object.hasOwn(res.headers, 'content-type'), false);
      let data = '';
      res.setEncoding('utf8');
      res.on('data', common.mustCall((chunk: string) => {
        data += chunk;
      }));
      res.on('end', common.mustCall(() => {
        assert.strictEqual(data, 'Internal Server Error');
        server.close();
      }));
    }));
  }));
}

{
  let resolve!: (value?: unknown) => void;
  const latch = new Promise((_resolve) => {
    resolve = _resolve;
  });
  const server: import("native:http").Server = createServer(common.mustCall(async (req: IncomingMessage, res: ServerResponse) => {
    server.close();

    // We will test that this header is cleaned up before forwarding.
    res.setHeader('content-type', 'application/json');
    res.write('{');
    req.resume();

    // Wait so the data is on the wire
    await latch;

    throw new Error('kaboom');
  }));

  server.listen(0, common.mustCall(() => {
    const req = request({
      method: 'GET',
      host: (server.address() as AddressInfo & { host?: string }).host,
      port: (server.address() as AddressInfo).port
    });

    req.end();

    req.on('response', common.mustCall((res: IncomingMessage) => {
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.headers['content-type'], 'application/json');
      resolve();

      let data = '';
      res.setEncoding('utf8');
      res.on('data', common.mustCall((chunk: string) => {
        data += chunk;
      }));

      req.on('close', common.mustCall(() => {
        assert.strictEqual(data, '{');
      }));
    }));
  }));
}

{
  const server = createServer(common.mustCall(async (req: IncomingMessage, res: ServerResponse) => {
    // We will test that this header is cleaned up before forwarding.
    res.writeHead(200);
    throw new Error('kaboom');
  }));

  server.listen(0, common.mustCall(() => {
    const req = request({
      method: 'GET',
      host: (server.address() as AddressInfo & { host?: string }).host,
      port: (server.address() as AddressInfo).port
    });

    req.end();
    req.on('error', common.mustCall((err) => {
      assert.strictEqual(err.code, 'ECONNRESET');
      server.close();
    }));
  }));
}
