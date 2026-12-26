// Port of test/parallel/test-https-agent-session-injection.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";

if (!common.hasCrypto)
  common.skip('missing crypto');

import https from "native:https";
import * as fixtures from "../common/fixtures.ts";

const options = {
  key: fixtures.readKey('agent1-key.pem'),

  // NOTE: Certificate Common Name is 'agent1'
  cert: fixtures.readKey('agent1-cert.pem'),

  // NOTE: TLS 1.3 creates new session ticket **after** handshake so
  // `getSession()` output will be different even if the session was reused
  // during the handshake.
  secureProtocol: 'TLSv1_2_method'
};

const ca = [ fixtures.readKey('ca1-cert.pem') ];

const server: import("native:https").Server = https.createServer(options, function(req: IncomingMessage, res: ServerResponse) {
  res.end('ok');
}).listen(0, common.mustCall(function(this: import("native:http").Server) {
  const port = (this.address() as AddressInfo).port;

  const req = https.get({
    port,
    path: '/',
    ca,
    servername: 'nodejs.org',
  }, common.mustNotCall());

  req.on('error', common.mustCall((err) => {
    assert.strictEqual(
      err.message,
      'Hostname/IP does not match certificate\'s altnames: ' +
        'Host: nodejs.org. is not cert\'s CN: agent1');

    const second = https.get({
      port,
      path: '/',
      ca,
      servername: 'nodejs.org',
    }, common.mustNotCall());

    second.on('error', common.mustCall((err) => {
      server.close();

      assert.strictEqual(
        err.message,
        'Hostname/IP does not match certificate\'s altnames: ' +
          'Host: nodejs.org. is not cert\'s CN: agent1');
    }));
  }));
}));
