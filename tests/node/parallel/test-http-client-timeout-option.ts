// Port of test/parallel/test-http-client-timeout-option.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: the call that passes an invalid argument on purpose is marked @ts-expect-error.
import { setTimeout } from "native:timers";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

assert.throws(() => {
  // @ts-expect-error: a null timeout (the test checks the error)
  http.request({ timeout: null });
}, /The "timeout" argument must be of type number/);

const options = {
  method: 'GET',
  port: undefined as number | undefined,
  host: '127.0.0.1',
  path: '/',
  timeout: 1
};

const server = http.createServer();

server.listen(0, options.host, function(this: import("native:http").Server) {
  options.port = (this.address() as AddressInfo).port;
  const req = http.request(options);
  req.on('error', function() {
    // This space is intentionally left blank
  });
  req.on('close', common.mustCall(() => {
    assert.strictEqual(req.destroyed, true);
    server.close();
  }));

  let timeout_events = 0;
  req.on('timeout', common.mustCall(() => timeout_events += 1));
  setTimeout(function() {
    req.destroy();
    assert.strictEqual(timeout_events, 1);
  }, common.platformTimeout(100));
  setTimeout(function() {
    req.end();
  }, common.platformTimeout(10));
});
