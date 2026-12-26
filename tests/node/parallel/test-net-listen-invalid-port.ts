// Port of test/parallel/test-net-listen-invalid-port.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: `address()` is `string | AddressInfo | null`; a TCP listen yields an AddressInfo, so the other shapes throw before `family`/`address` are read.
import "native:string";
import * as common from "../common/index.ts";

// This test ensures that port numbers are validated in *all* kinds of `listen`
// calls. If an invalid port is supplied, ensures a `RangeError` is thrown.
// https://github.com/nodejs/node/issues/5727

import assert from "native:assert";
import net from "native:net";

const invalidPort = -1 >>> 0;

new net.Server().listen(0, function(this: import("native:net").Server) {
  const address = this.address();
  if (address === null || typeof address === 'string') throw new Error('expected an AddressInfo');
  const key = `${address.family.slice(-1)}:${address.address}:0`;

  assert.strictEqual(this._connectionKey, key);
  this.close();
});

// The first argument is a configuration object
assert.throws(() => {
  new net.Server().listen({ port: invalidPort }, common.mustNotCall());
}, {
  code: 'ERR_SOCKET_BAD_PORT',
  name: 'RangeError'
});

// The first argument is the port, no IP given.
assert.throws(() => {
  new net.Server().listen(invalidPort, common.mustNotCall());
}, {
  code: 'ERR_SOCKET_BAD_PORT',
  name: 'RangeError'
});

// The first argument is the port, the second an IP.
assert.throws(() => {
  new net.Server().listen(invalidPort, '0.0.0.0', common.mustNotCall());
}, {
  code: 'ERR_SOCKET_BAD_PORT',
  name: 'RangeError'
});
