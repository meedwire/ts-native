// Port of test/parallel/test-http-server-unconsume.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { Buffer } from "native:buffer";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
import net from "native:net";

(['on', 'addListener', 'prependListener'] as const).forEach((testFn) => {
  let received = '';

  const server: import("native:http").Server = http.createServer(function(req: IncomingMessage, res: ServerResponse) {
    res.writeHead(200);
    res.end();

    req.socket[testFn]('data', function(data: Buffer) {
      received += data;
    });

    server.close();
  }).listen(0, function(this: import("native:http").Server) {
    const socket: import("native:net").Socket = net.connect((this.address() as AddressInfo).port, function() {
      socket.write('PUT / HTTP/1.1\r\nHost: example.com\r\n\r\n');

      socket.once('data', function() {
        socket.end('hello world');
      });

      socket.on('end', common.mustCall(() => {
        assert.strictEqual(received, 'hello world',
                           `failed for socket.${testFn}`);
      }));
    });
  });
});
