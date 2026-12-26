// Port of test/parallel/test-https-agent-keylog.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { Buffer } from "native:buffer";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import https from "native:https";
import * as fixtures from "../common/fixtures.ts";

const server = https.createServer({
  key: fixtures.readKey('agent2-key.pem'),
  cert: fixtures.readKey('agent2-cert.pem'),
  // Amount of keylog events depends on negotiated protocol
  // version, so force a specific one:
  minVersion: 'TLSv1.3',
  maxVersion: 'TLSv1.3',
}, (req: IncomingMessage, res: ServerResponse) => {
  res.end('bye');
}).listen(() => {
  https.get({
    port: (server.address() as AddressInfo).port,
    rejectUnauthorized: false,
  }, (res: IncomingMessage) => {
    res.resume();
    res.on('end', () => {
      // Trigger TLS connection reuse
      https.get({
        port: (server.address() as AddressInfo).port,
        rejectUnauthorized: false,
      }, (res: IncomingMessage) => {
        server.close();
        res.resume();
      });
    });
  });
});

const verifyKeylog = (line: unknown, tlsSocket: { encrypted: unknown; }) => {
  assert(Buffer.isBuffer(line));
  assert.strictEqual(tlsSocket.encrypted, true);
};
server.on('keylog', common.mustCall(verifyKeylog, 10));
https.globalAgent.on('keylog', common.mustCall(verifyKeylog, 10));
