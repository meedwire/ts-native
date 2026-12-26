// Port of test/parallel/test-http-server-clear-timer.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: _http_server (kConnectionsCheckingInterval).
import "native:string";
import * as common from "../common/index.ts";
import http from "native:http";
import assert from "native:assert";
const { kConnectionsCheckingInterval } = require('_http_server');

let i = 0;
let timer: { _destroyed: unknown; };
const server = http.createServer();
server.on('listening', common.mustCall(() => {
  // If there was a timer, it must be destroyed
  if (timer) {
    assert.ok(timer._destroyed);
  }
  // Save the last timer
  timer = server[kConnectionsCheckingInterval];
  if (++i === 2) {
    server.close(() => {
      assert.ok(timer._destroyed);
    });
  }
}, 2));
server.emit('listening');
server.emit('listening');
