// Port of test/parallel/test-tls-wrap-timeout.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: internal/timers.
// Flags: --expose-internals
import process from "native:process";
import { setTimeout, setImmediate } from "native:timers";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
const { kTimeout, TIMEOUT_MAX } = require('internal/timers');

if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";
import net from "native:net";
import * as fixtures from "../common/fixtures.ts";

const options = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem')
};

const server = tls.createServer(options, common.mustCall((c) => {
  setImmediate(() => {
    c.write('hello', () => {
      setImmediate(() => {
        c.destroy();
        server.close();
      });
    });
  });
}));

let socket;
let lastIdleStart: number;

server.listen(0, () => {
  socket = net.connect((server.address() as AddressInfo).port, function() {
    const s = socket.setTimeout(TIMEOUT_MAX, function() {
      throw new Error('timeout');
    });
    assert.ok(s instanceof net.Socket);

    assert.notStrictEqual(socket[kTimeout]._idleTimeout, -1);
    lastIdleStart = socket[kTimeout]._idleStart;

    const tsocket = tls.connect({
      socket: socket,
      rejectUnauthorized: false
    });
    tsocket.resume();
  });
});

process.on('exit', () => {
  assert.strictEqual(socket[kTimeout]._idleTimeout, -1);
  assert(lastIdleStart < socket[kTimeout]._idleStart);
});
