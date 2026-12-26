// Port of test/parallel/test-http-headers-distinct-proto.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
import net from "native:net";

// Regression test: sending a __proto__ header must not crash the server
// when accessing req.headersDistinct or req.trailersDistinct.

const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  const headers = req.headersDistinct;
  assert.strictEqual(Object.getPrototypeOf(headers), null);
  assert.deepStrictEqual(Object.getOwnPropertyDescriptor(headers, '__proto__')!.value, ['test']);
  res.end();
}));

server.listen(0, common.mustCall(() => {
  const port = (server.address() as AddressInfo).port;

  const client: import("native:net").Socket = net.connect(port, common.mustCall(() => {
    client.write(
      'GET / HTTP/1.1\r\n' +
      'Host: localhost\r\n' +
      '__proto__: test\r\n' +
      'Connection: close\r\n' +
      '\r\n',
    );
  }));

  client.on('end', common.mustCall(() => {
    server.close();
  }));

  client.resume();
}));
