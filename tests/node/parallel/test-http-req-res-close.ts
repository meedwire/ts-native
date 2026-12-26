// Port of test/parallel/test-http-req-res-close.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setTimeout } from "native:timers";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";
import assert from "native:assert";

// When the response is ended immediately, `req` should emit `close`
// after `res`
{
  const server: import("native:http").Server = new http.Server(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    let resClosed = false;
    let reqClosed = false;

    res.end();
    let resFinished = false;
    res.on('finish', common.mustCall(() => {
      resFinished = true;
      assert.strictEqual(resClosed, false);
      assert.strictEqual(res.destroyed, false);
      assert.strictEqual(resClosed, false);
    }));
    assert.strictEqual(req.destroyed, false);
    res.on('close', common.mustCall(() => {
      resClosed = true;
      assert.strictEqual(resFinished, true);
      assert.strictEqual(reqClosed, false);
      assert.strictEqual(res.destroyed, true);
    }));
    assert.strictEqual(req.destroyed, false);
    req.on('end', common.mustCall(() => {
      assert.strictEqual(req.destroyed, false);
    }));
    req.on('close', common.mustCall(() => {
      reqClosed = true;
      assert.strictEqual(resClosed, true);
      assert.strictEqual(req.destroyed, true);
      assert.strictEqual(req._readableState.ended, true);
    }));
    res.socket!.on('close', () => server.close());
  }));

  server.listen(0, common.mustCall(() => {
    http.get({ port: (server.address() as AddressInfo).port }, common.mustCall());
  }));
}

// When there's no `data` handler attached to `req`,
// `req` should emit `close` after `res`.
{
  const server: import("native:http").Server = new http.Server(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    let resClosed = false;
    let reqClosed = false;

    // This time, don't end the response immediately
    setTimeout(() => res.end(), 100);
    let resFinished = false;
    res.on('finish', common.mustCall(() => {
      resFinished = true;
      assert.strictEqual(resClosed, false);
      assert.strictEqual(res.destroyed, false);
      assert.strictEqual(resClosed, false);
    }));
    assert.strictEqual(req.destroyed, false);
    res.on('close', common.mustCall(() => {
      resClosed = true;
      assert.strictEqual(resFinished, true);
      assert.strictEqual(reqClosed, false);
      assert.strictEqual(res.destroyed, true);
    }));
    assert.strictEqual(req.destroyed, false);
    req.on('end', common.mustCall(() => {
      assert.strictEqual(req.destroyed, false);
    }));
    req.on('close', common.mustCall(() => {
      reqClosed = true;
      assert.strictEqual(resClosed, true);
      assert.strictEqual(req.destroyed, true);
      assert.strictEqual(req._readableState.ended, true);
    }));
    res.socket!.on('close', () => server.close());
  }));

  server.listen(0, common.mustCall(() => {
    http.get({ port: (server.address() as AddressInfo).port }, common.mustCall());
  }));
}

// When a `data` handler is `attached` to `req`
// (i.e. the server is consuming  data from it), `req` should emit `close`
// before `res`.
// https://github.com/nodejs/node/pull/33035 introduced this change in behavior.
// See https://github.com/nodejs/node/pull/33035#issuecomment-751482764
{
  const server: import("native:http").Server = new http.Server(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    let resClosed = false;
    let reqClosed = false;

    // Don't end the response immediately
    setTimeout(() => res.end(), 100);
    let resFinished = false;
    req.on('data', () => {});
    res.on('finish', common.mustCall(() => {
      resFinished = true;
      assert.strictEqual(resClosed, false);
      assert.strictEqual(res.destroyed, false);
      assert.strictEqual(resClosed, false);
    }));
    assert.strictEqual(req.destroyed, false);
    res.on('close', common.mustCall(() => {
      resClosed = true;
      assert.strictEqual(resFinished, true);
      assert.strictEqual(reqClosed, true);
      assert.strictEqual(res.destroyed, true);
    }));
    assert.strictEqual(req.destroyed, false);
    req.on('end', common.mustCall(() => {
      assert.strictEqual(req.destroyed, false);
    }));
    req.on('close', common.mustCall(() => {
      reqClosed = true;
      assert.strictEqual(resClosed, false);
      assert.strictEqual(req.destroyed, true);
      assert.strictEqual(req._readableState.ended, true);
    }));
    res.socket!.on('close', () => server.close());
  }));

  server.listen(0, common.mustCall(() => {
    http.get({ port: (server.address() as AddressInfo).port }, common.mustCall());
  }));
}
