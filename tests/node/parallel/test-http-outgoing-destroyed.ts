// Port of test/parallel/test-http-outgoing-destroyed.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";
import assert from "native:assert";

{
  const server: import("native:http").Server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    assert.strictEqual(res.closed, false);
    req.pipe(res);
    res.on('error', common.mustNotCall());
    res.on('close', common.mustCall(() => {
      assert.strictEqual(res.closed, true);
      res.end('asd');
      process.nextTick(() => {
        server.close();
      });
    }));
  })).listen(0, () => {
    http
      .request({
        port: (server.address() as AddressInfo).port,
        method: 'PUT'
      })
      .on('response', (res: IncomingMessage) => {
        res.destroy();
      })
      .write('asd');
  });
}

{
  const server: import("native:http").Server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    assert.strictEqual(res.closed, false);
    req.pipe(res);
    res.on('error', common.mustNotCall());
    res.on('close', common.mustCall(() => {
      assert.strictEqual(res.closed, true);
      process.nextTick(() => {
        server.close();
      });
    }));
    const err = new Error('Destroy test');
    res.destroy(err);
    assert.strictEqual(res.errored, err);
  })).listen(0, () => {
    http
      .request({
        port: (server.address() as AddressInfo).port,
        method: 'PUT'
      })
      .on('error', common.mustCall())
      .write('asd');
  });
}

{
  const server: import("native:http").Server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    assert.strictEqual(res.closed, false);
    res.end();
    res.destroy();
    // Make sure not to emit 'error' after .destroy().
    res.end('asd');
    assert.strictEqual(res.errored, undefined);
  })).listen(0, () => {
    http
      .request({
        port: (server.address() as AddressInfo).port,
        method: 'GET'
      })
      .on('response', common.mustCall((res: IncomingMessage) => {
        res.resume().on('end', common.mustCall(() => {
          server.close();
        }));
      }))
      .end();
  });
}
