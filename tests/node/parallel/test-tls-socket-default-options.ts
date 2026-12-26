// Port of test/parallel/test-tls-socket-default-options.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: the TLSSocket's TLSWrap handle (this.ssl.verifyError()).
import "native:string";
import { connect, keys, tls } from "../common/fixtures-tls-connect.ts";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import * as fixtures from "../common/fixtures.ts";

// Test directly created TLS sockets and options.

import assert from "native:assert";

test(undefined, (err: { message: unknown; }) => {
  assert.strictEqual(err.message, 'unable to verify the first certificate');
});

test({}, (err: { message: unknown; }) => {
  assert.strictEqual(err.message, 'unable to verify the first certificate');
});

test(
  { secureContext: tls.createSecureContext({ ca: keys.agent1.ca }) },
  (err: unknown) => { assert.ifError(err); });

test(
  { ca: keys.agent1.ca },
  (err: unknown) => { assert.ifError(err); });

// Secure context options, like ca, are ignored if a sec ctx is explicitly
// provided.
test(
  { secureContext: tls.createSecureContext(), ca: keys.agent1.ca },
  (err: { message: unknown; }) => {
    assert.strictEqual(err.message,
                       'unable to verify the first certificate');
  });

function test(client: undefined | {} | { secureContext: import("native:tls").SecureContext; } | { ca: string; } | { secureContext: import("native:tls").SecureContext; ca: string; }, callback: ((err: { message: unknown; }) => void) | ((err: unknown) => void)) {
  callback = common.mustCall(callback);
  connect({
    server: {
      key: keys.agent1.key,
      cert: keys.agent1.cert,
    },
  }, function(err, pair, cleanup) {
    assert.strictEqual(err.message, 'unable to verify the first certificate');
    let recv = '';
    pair.server.server!.once('secureConnection', common.mustCall((conn: Socket) => {
      conn.on('data', (data) => recv += data);
      conn.on('end', common.mustCall(() => {
        // Server sees nothing wrong with connection, even though the client's
        // authentication of the server cert failed.
        assert.strictEqual(recv, 'hello');
        cleanup();
      }));
    }));

    // `new TLSSocket` doesn't support the 'secureConnect' event on client side,
    // and doesn't error if authentication failed. Caller must explicitly check
    // for failure.
    (new tls.TLSSocket(null, client)).connect((pair.server.server!.address() as AddressInfo).port)
      .on('connect', common.mustCall(function(this: Socket) {
        this.end('hello');
      }))
      .on('secure', common.mustCall(function() {
        callback(this.ssl.verifyError());
      }));
  });
}
