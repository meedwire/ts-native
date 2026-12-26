// Port of test/parallel/test-tls-generic-stream.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: `read()` is `unknown` in native:stream; `assert.ok(received instanceof Buffer)` narrows it (no setEncoding, so a Buffer).
import { Buffer } from "native:buffer";
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import * as fixtures from "../common/fixtures.ts";
import { duplexPair } from "native:stream";
import assert from "native:assert";
import { TLSSocket, connect } from "native:tls";

const key = fixtures.readKey('agent1-key.pem');
const cert = fixtures.readKey('agent1-cert.pem');
const ca = fixtures.readKey('ca1-cert.pem');

const [ clientSide, serverSide ] = duplexPair();

const clientTLS = connect({
  socket: clientSide,
  ca,
  host: 'agent1'  // Hostname from certificate
});
const serverTLS = new TLSSocket(serverSide, {
  isServer: true,
  key,
  cert,
  ca
});

assert.strictEqual(clientTLS.connecting, false);
assert.strictEqual(serverTLS.connecting, false);

clientTLS.on('secureConnect', common.mustCall(() => {
  clientTLS.write('foobar', common.mustCall(() => {
    const received = serverTLS.read();
    assert.ok(received instanceof Buffer);
    assert.strictEqual(received.toString(), 'foobar');
    assert.strictEqual(clientTLS._handle.writeQueueSize, 0);
  }));
  assert.ok(clientTLS._handle.writeQueueSize > 0);
}));
