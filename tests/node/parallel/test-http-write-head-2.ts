// Port of test/parallel/test-http-write-head-2.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

// Verify that ServerResponse.writeHead() works with arrays.

{
  const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('test', '1');
    res.writeHead(200, [ 'test', '2', 'test2', '2' ]);
    res.end();
  }));

  server.listen(0, common.mustCall(() => {
    http.get({ port: (server.address() as AddressInfo).port }, common.mustCall((res: IncomingMessage) => {
      assert.strictEqual(res.headers.test, '2');
      assert.strictEqual(res.headers.test2, '2');
      res.resume().on('end', common.mustCall(() => {
        server.close();
      }));
    }));
  }));
}

{
  const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    res.writeHead(200, [ 'test', '1', 'test2', '2' ]);
    res.end();
  }));

  server.listen(0, common.mustCall(() => {
    http.get({ port: (server.address() as AddressInfo).port }, common.mustCall((res: IncomingMessage) => {
      assert.strictEqual(res.headers.test, '1');
      assert.strictEqual(res.headers.test2, '2');
      res.resume().on('end', common.mustCall(() => {
        server.close();
      }));
    }));
  }));
}


{
  const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    try {
      res.writeHead(200, [ 'test', '1', 'test2', '2', 'asd' ]);
    } catch (err) {
      assert.strictEqual(common.errorCode(err), 'ERR_INVALID_ARG_VALUE');
    }
    res.end();
  }));

  server.listen(0, common.mustCall(() => {
    http.get({ port: (server.address() as AddressInfo).port }, common.mustCall((res: IncomingMessage) => {
      res.resume().on('end', common.mustCall(() => {
        server.close();
      }));
    }));
  }));
}

{
  const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    res.writeHead(200, undefined, [ 'foo', 'bar' ]);
    res.end();
  }));

  server.listen(0, common.mustCall(() => {
    http.get({ port: (server.address() as AddressInfo).port }, common.mustCall((res: IncomingMessage) => {
      assert.strictEqual(res.statusMessage, 'OK');
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.headers.foo, 'bar');
      res.resume().on('end', common.mustCall(() => {
        server.close();
      }));
    }));
  }));
}
