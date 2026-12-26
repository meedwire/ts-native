// Port of test/parallel/test-http-request-host-header.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

{
  const server = http.createServer(common.mustNotCall((req: IncomingMessage, res: ServerResponse) => {
    res.writeHead(200);
    res.end();
  }));

  // From RFC 7230 5.4 https://datatracker.ietf.org/doc/html/rfc7230#section-5.4
  // A server MUST respond with a 400 (Bad Request) status code to any
  // HTTP/1.1 request message that lacks a Host header field
  server.listen(0, common.mustCall(() => {
    http.get({ port: (server.address() as AddressInfo).port, headers: [] }, (res: IncomingMessage) => {
      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.headers.connection, 'close');
      res.resume().on('end', common.mustCall(() => {
        server.close();
      }));
    });
  }));
}

{
  const server = http.createServer({ requireHostHeader: false }, common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    res.writeHead(200, ['test', '1']);
    res.end();
  }));

  server.listen(0, common.mustCall(() => {
    http.get({ port: (server.address() as AddressInfo).port, headers: [] }, (res: IncomingMessage) => {
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.headers.test, '1');
      res.resume().on('end', common.mustCall(() => {
        server.close();
      }));
    });
  }));
}
