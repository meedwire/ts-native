// Port of test/parallel/test-tls-alert-handling.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto) {
  common.skip('missing crypto');
}

import { hasOpenSSL, hasOpenSSL3 } from "../common/crypto.ts";

import assert from "native:assert";
import net from "native:net";
import tls from "native:tls";
import * as fixtures from "../common/fixtures.ts";

let clientClosed = false;
let errorReceived = false;
function canCloseServer() {
  return clientClosed && errorReceived;
}

function loadPEM(n: string) {
  return fixtures.readKey(`${n}.pem`, 'utf-8');
}

const opts = {
  key: loadPEM('agent2-key'),
  cert: loadPEM('agent2-cert')
};

const max_iter = 20;
let iter = 0;

const errorHandler = common.mustCall((err) => {
  let expectedErrorCode = 'ERR_SSL_WRONG_VERSION_NUMBER';
  let expectedErrorReason = /wrong[\s_]version[\s_]number/i;
  if (hasOpenSSL(3, 2)) {
    expectedErrorCode = 'ERR_SSL_PACKET_LENGTH_TOO_LONG';
    expectedErrorReason = /packet[\s_]length[\s_]too[\s_]long/i;
  };

  assert.strictEqual(err.code, expectedErrorCode);
  assert.strictEqual(err.library, 'SSL routines');
  if (!hasOpenSSL3) assert.strictEqual(err.function, 'ssl3_get_record');
  assert.match(err.reason, expectedErrorReason);
  errorReceived = true;
  if (canCloseServer())
    server.close();
});
const server = tls.createServer(opts, common.mustCall(function(s) {
  s.pipe(s);
  s.on('error', errorHandler);
}, 2));

server.listen(0, common.mustCall(function() {
  sendClient();
}));

server.on('tlsClientError', common.mustNotCall());

server.on('error', common.mustNotCall());

function sendClient() {
  const client = tls.connect((server.address() as AddressInfo).port, {
    rejectUnauthorized: false
  });
  client.on('data', common.mustCall(function() {
    if (iter++ === 2) sendBADTLSRecord();
    if (iter < max_iter) {
      client.write('a');
      return;
    }
    client.end();
  }, max_iter));
  client.write('a', common.mustCall());
  client.on('error', common.mustNotCall());
  client.on('close', common.mustCall(function() {
    clientClosed = true;
    if (canCloseServer())
      server.close();
  }));
}


function sendBADTLSRecord() {
  const BAD_RECORD = Buffer.from([0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
  const socket = net.connect((server.address() as AddressInfo).port);
  const client: import("native:tls").TLSSocket = tls.connect({
    socket: socket,
    rejectUnauthorized: false
  }, common.mustCall(function() {
    client.write('x');
    client.on('data', (data) => {
      socket.end(BAD_RECORD);
    });
  }));
  client.on('error', common.mustCall((err) => {
    let expectedErrorCode = 'ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION';
    let expectedErrorReason = /tlsv1[\s_]alert[\s_]protocol[\s_]version/i;
    if (hasOpenSSL(3, 2)) {
      expectedErrorCode = 'ERR_SSL_TLSV1_ALERT_RECORD_OVERFLOW';
      expectedErrorReason = /tlsv1[\s_]alert[\s_]record[\s_]overflow/i;
    }
    assert.strictEqual(err.code, expectedErrorCode);
    assert.strictEqual(err.library, 'SSL routines');
    if (!hasOpenSSL3)
      assert.strictEqual(err.function, 'ssl3_read_bytes');
    assert.match(err.reason!, expectedErrorReason);
  }));
}
