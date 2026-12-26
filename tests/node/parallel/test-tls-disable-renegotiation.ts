// Port of test/parallel/test-tls-disable-renegotiation.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: `client` and `ok` get explicit types (self-referential initializers are implicit any; `renegotiate` returns `boolean | undefined`).
// `@ts-expect-error` on the four `renegotiate(...)` calls that pass invalid arguments on purpose (inside assert.throws, ERR_INVALID_ARG_TYPE).
// Adapted: tls.Server(...)/https.Server(...)/https.Agent(...) without `new` take `new` (Node's constructors return `new` themselves).
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import * as fixtures from "../common/fixtures.ts";

// Tests that calling disableRenegotiation on a TLSSocket stops renegotiation.

if (!common.hasCrypto)
  common.skip('missing crypto');

import tls from "native:tls";

// Renegotiation as a protocol feature was dropped after TLS1.2.
tls.DEFAULT_MAX_VERSION = 'TLSv1.2';

const options = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem'),
};

const server = new tls.Server(options, common.mustCall((socket: import("native:tls").TLSSocket) => {
  socket.on('error', common.mustCall((err) => {
    common.expectsError({
      name: 'Error',
      code: 'ERR_TLS_RENEGOTIATION_DISABLED',
      message: 'TLS session renegotiation disabled for this socket'
    })(err);
    socket.destroy();
    server.close();
  }));
  // Disable renegotiation after the first chunk of data received.
  // Demonstrates that renegotiation works successfully up until
  // disableRenegotiation is called.
  socket.on('data', common.mustCall((chunk) => {
    socket.write(chunk);
    socket.disableRenegotiation();
  }));
  socket.on('secure', common.mustCall(() => {
    assert(socket._handle.handshakes < 2,
           `Too many handshakes [${socket._handle.handshakes}]`);
  }));
}));


server.listen(0, common.mustCall(() => {
  const port = (server.address() as AddressInfo).port;
  const options = {
    rejectUnauthorized: false,
    port
  };
  const client: import("native:tls").TLSSocket = tls.connect(options, common.mustCall(() => {

    assert.throws(
      // @ts-expect-error: invalid argument on purpose, asserted as ERR_INVALID_ARG_TYPE.
      () => client.renegotiate(), {
      code: 'ERR_INVALID_ARG_TYPE',
      name: 'TypeError',
    });

    assert.throws(
      // @ts-expect-error: invalid argument on purpose, asserted as ERR_INVALID_ARG_TYPE.
      () => client.renegotiate(common.mustNotCall()), {
      code: 'ERR_INVALID_ARG_TYPE',
      name: 'TypeError',
    });

    assert.throws(
      // @ts-expect-error: invalid argument on purpose, asserted as ERR_INVALID_ARG_TYPE.
      () => client.renegotiate({}, false), {
      code: 'ERR_INVALID_ARG_TYPE',
      name: 'TypeError',
    });

    assert.throws(
      // @ts-expect-error: invalid argument on purpose, asserted as ERR_INVALID_ARG_TYPE.
      () => client.renegotiate({}, null), {
      code: 'ERR_INVALID_ARG_TYPE',
      name: 'TypeError',
    });


    // Negotiation is still permitted for this first
    // attempt. This should succeed.
    let ok: boolean | undefined = client.renegotiate(options, common.mustSucceed(() => {
      // Once renegotiation completes, we write some
      // data to the socket, which triggers the on
      // data event on the server. After that data
      // is received, disableRenegotiation is called.
      client.write('data', common.mustCall(() => {
        // This second renegotiation attempt should fail
        // and the callback should never be invoked. The
        // server will simply drop the connection after
        // emitting the error.
        ok = client.renegotiate(options, common.mustNotCall());
        assert.strictEqual(ok, true);
      }));
    }));
    assert.strictEqual(ok, true);
    client.on('secureConnect', common.mustCall());
    client.on('secure', common.mustCall());
  }));
}));
