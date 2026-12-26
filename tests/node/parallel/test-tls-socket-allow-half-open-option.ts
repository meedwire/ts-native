// Port of test/parallel/test-tls-socket-allow-half-open-option.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import * as common from "../common/index.ts";

// Test the `allowHalfOpen` option of the `tls.TLSSocket` constructor.

if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import net from "native:net";
import stream from "native:stream";
import tls from "native:tls";

{
  // The option is ignored when the `socket` argument is a `net.Socket`.
  const socket = new tls.TLSSocket(new net.Socket(), { allowHalfOpen: true });
  assert.strictEqual(socket.allowHalfOpen, false);
}

{
  // The option is ignored when the `socket` argument is a generic
  // `stream.Duplex`.
  const duplex = new stream.Duplex({
    allowHalfOpen: false,
    read() {}
  });
  const socket = new tls.TLSSocket(duplex, { allowHalfOpen: true });
  assert.strictEqual(socket.allowHalfOpen, false);
}

{
  const socket = new tls.TLSSocket();
  assert.strictEqual(socket.allowHalfOpen, false);
}

{
  // The option is honored when the `socket` argument is not specified.
  const socket = new tls.TLSSocket(undefined, { allowHalfOpen: true });
  assert.strictEqual(socket.allowHalfOpen, true);
}
