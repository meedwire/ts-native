// Port of test/parallel/test-http-upgrade-binary.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import { mustCall } from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
import net from "native:net";

// https://github.com/nodejs/node/issues/17789 - a connection upgrade response
// that has a Transfer-Encoding header and a body whose first byte is > 127
// triggers a bug where said byte is skipped over.
net.createServer(mustCall(function(this: import("native:net").Server, conn: Socket) {
  conn.write('HTTP/1.1 101 Switching Protocols\r\n' +
             'Connection: upgrade\r\n' +
             'Transfer-Encoding: chunked\r\n' +
             'Upgrade: websocket\r\n' +
             '\r\n' +
             '\u0080', 'latin1');
  this.close();
})).listen(0, mustCall(function(this: import("native:net").Server) {
  http.get({
    host: (this.address() as AddressInfo & { host?: string }).host,
    port: (this.address() as AddressInfo).port,
    headers: { 'Connection': 'upgrade', 'Upgrade': 'websocket' },
  }).on('upgrade', mustCall((res, conn, head) => {
    assert.strictEqual(head.length, 1);
    assert.strictEqual(head[0], 128);
    conn.destroy();
  }));
}));
