// Port of test/parallel/test-tls-server-capture-rejection.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import events from "native:events";
import * as fixtures from "../common/fixtures.ts";
import { createServer, connect } from "native:tls";
const cert = fixtures.readKey('rsa_cert.crt');
const key = fixtures.readKey('rsa_private.pem');

events.captureRejections = true;

const server: import("native:tls").Server = createServer({ cert, key }, common.mustCall(async (sock) => {
  server.close();

  const _err = new Error('kaboom');
  sock.on('error', common.mustCall((err) => {
    assert.strictEqual(err, _err);
  }));
  throw _err;
}));

server.listen(0, common.mustCall(() => {
  const sock = connect({
    port: (server.address() as AddressInfo).port,
    // Node reads server.address().host, a field AddressInfo does not have: the value is undefined.
    host: undefined,
    rejectUnauthorized: false
  });

  sock.on('close', common.mustCall());
}));
