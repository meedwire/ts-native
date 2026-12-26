// Port of test/parallel/test-http-client-timeout-on-connect.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: internal/timers.
// Flags: --expose-internals
import { setTimeout } from "native:timers";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
const { kTimeout } = require('internal/timers');

const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  // This space is intentionally left blank.
});

server.listen(0, common.localhostIPv4, common.mustCall(() => {
  const port = (server.address() as AddressInfo).port;
  const req = http.get(
    `http://${common.localhostIPv4}:${port}`,
    { agent: new http.Agent() }
  );

  req.setTimeout(1);
  req.on('socket', common.mustCall((socket: Socket) => {
    assert.strictEqual(socket[kTimeout], null);
    socket.on('connect', common.mustCall(() => {
      assert.strictEqual(socket[kTimeout]._idleTimeout, 1);
    }));
  }));
  req.on('timeout', common.mustCall(() => req.abort()));
  req.on('error', common.mustCall((err) => {
    assert.strictEqual(err.message, 'socket hang up');
    server.close();
  }));
}));
