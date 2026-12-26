// Port of test/parallel/test-tls-error-servername.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: invalid servernames are passed on purpose (@ts-expect-error).
// This tests the errors thrown from TLSSocket.prototype.setServername
import "native:string";
import * as common from "../common/index.ts";
import * as fixtures from "../common/fixtures.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import { connect, TLSSocket } from "native:tls";
import { duplexPair } from "native:stream";
const [ clientSide, serverSide ] = duplexPair();

const key = fixtures.readKey('agent1-key.pem');
const cert = fixtures.readKey('agent1-cert.pem');
const ca = fixtures.readKey('ca1-cert.pem');

const client = connect({
  socket: clientSide,
  ca,
  host: 'agent1'  // Hostname from certificate
});

[undefined, null, 1, true, {}].forEach((value) => {
  assert.throws(() => {
    // @ts-expect-error: an invalid servername on purpose (ERR_INVALID_ARG_TYPE).
    client.setServername(value);
  }, {
    code: 'ERR_INVALID_ARG_TYPE',
    message: 'The "name" argument must be of type string.' +
             common.invalidArgTypeHelper(value)
  });
});

const server = new TLSSocket(serverSide, {
  isServer: true,
  key,
  cert,
  ca
});

assert.throws(() => {
  server.setServername('localhost');
}, {
  code: 'ERR_TLS_SNI_FROM_SERVER',
  message: 'Cannot issue SNI from a TLS server-side socket'
});
