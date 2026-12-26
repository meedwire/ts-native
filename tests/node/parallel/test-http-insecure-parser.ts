// Port of test/parallel/test-http-insecure-parser.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Flags: --insecure-http-parser
import { Buffer } from "native:buffer";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
import net from "native:net";

const server = http.createServer(function(req: IncomingMessage, res: ServerResponse) {
  assert.strictEqual(req.headers['content-type'], 'text/te\bt');
  req.pipe(res);
});

server.listen(0, common.mustCall(function(this: import("native:http").Server) {
  const bufs: Buffer[] = [];
  const client: import("native:net").Socket = net.connect(
    (this.address() as AddressInfo).port,
    function() {
      client.write(
        'GET / HTTP/1.1\r\n' +
        'Content-Type: text/te\x08t\r\n' +
        'Host: example.com' +
        'Connection: close\r\n\r\n');
    }
  );
  client.on('data', function(chunk) {
    bufs.push(chunk);
  });
  client.on('end', common.mustCall(function() {
    const head = Buffer.concat(bufs)
      .toString('latin1')
      .split('\r\n')[0];
    assert.strictEqual(head, 'HTTP/1.1 200 OK');
    server.close();
  }));
}));
