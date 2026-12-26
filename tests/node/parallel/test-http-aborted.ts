// Port of test/parallel/test-http-aborted.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";
import assert from "native:assert";

{
  const server: import("native:http").Server = http.createServer(common.mustCall(function(req: IncomingMessage, res: ServerResponse) {
    req.on('aborted', common.mustCall(function(this: IncomingMessage) {
      assert.strictEqual(this.aborted, true);
    }));
    req.on('error', common.mustCall(function(err) {
      assert.strictEqual(err.code, 'ECONNRESET');
      assert.strictEqual(err.message, 'aborted');
      server.close();
    }));
    assert.strictEqual(req.aborted, false);
    res.write('hello');
  }));

  server.listen(0, common.mustCall(() => {
    const req: import("native:http").ClientRequest = http.get({
      port: (server.address() as AddressInfo).port,
      headers: { connection: 'keep-alive' }
    }, common.mustCall((res: IncomingMessage) => {
      res.on('aborted', common.mustCall(() => {
        assert.strictEqual(res.aborted, true);
      }));
      res.on('error', common.expectsError({
        code: 'ECONNRESET',
        message: 'aborted'
      }));
      req.abort();
    }));
  }));
}

{
  // Don't crash if no 'error' handler on server request.

  const server: import("native:http").Server = http.createServer(common.mustCall(function(req: IncomingMessage, res: ServerResponse) {
    req.on('aborted', common.mustCall(function(this: IncomingMessage) {
      assert.strictEqual(this.aborted, true);
      server.close();
    }));
    assert.strictEqual(req.aborted, false);
    res.write('hello');
  }));

  server.listen(0, common.mustCall(() => {
    const req: import("native:http").ClientRequest = http.get({
      port: (server.address() as AddressInfo).port,
      headers: { connection: 'keep-alive' }
    }, common.mustCall((res: IncomingMessage) => {
      res.on('aborted', common.mustCall(() => {
        assert.strictEqual(res.aborted, true);
      }));
      req.abort();
    }));
  }));
}
