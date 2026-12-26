// Port of test/parallel/test-http-outgoing-message-capture-rejection.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import events from "native:events";
import { createServer, request } from "native:http";

events.captureRejections = true;

{
  const server: import("native:http").Server = createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    const _err = new Error('kaboom');
    res.on('drain', common.mustCall(async () => {
      throw _err;
    }));

    res.socket!.on('error', common.mustCall((err) => {
      assert.strictEqual(err, _err);
      server.close();
    }));

    // Write until there is space in the buffer
    res.writeHead(200, { 'Connection': 'close' });
    while (res.write('hello'));
  }));

  server.listen(0, common.mustCall(() => {
    const req = request({
      method: 'GET',
      host: (server.address() as AddressInfo & { host?: string }).host,
      port: (server.address() as AddressInfo).port
    });

    req.end();

    req.on('response', common.mustCall((res: IncomingMessage) => {
      res.on('aborted', common.mustCall());
      res.on('error', common.expectsError({
        code: 'ECONNRESET'
      }));
      res.resume();
    }));
  }));
}

{
  let _res: ServerResponse;
  let shouldEnd = false;
  // Not using mustCall here, because it is OS-dependant.
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    // So that we cleanly stop
    _res = res;

    if (shouldEnd) {
      res.end();
    }
  });

  server.listen(0, common.mustCall(() => {
    const _err = new Error('kaboom');

    const req = request({
      method: 'POST',
      host: (server.address() as AddressInfo & { host?: string }).host,
      port: (server.address() as AddressInfo).port
    });

    req.on('response', common.mustNotCall((res: IncomingMessage) => {
      // So that we cleanly stop
      res.resume();
      server.close();
    }));

    req.on('error', common.mustCall((err) => {
      server.close();
      // On some variants of Windows, this can happen before
      // the server has received the request.
      if (_res) {
        _res.end();
      } else {
        shouldEnd = true;
      }
      assert.strictEqual(err, _err);
    }));

    req.on('drain', common.mustCall(async () => {
      throw _err;
    }));

    // Write until there is space in the buffer
    while (req.write('hello'));
  }));
}
