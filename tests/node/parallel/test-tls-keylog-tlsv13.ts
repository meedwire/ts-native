// Port of test/parallel/test-tls-keylog-tlsv13.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";
import * as fixtures from "../common/fixtures.ts";

const server = tls.createServer({
  key: fixtures.readKey('agent2-key.pem'),
  cert: fixtures.readKey('agent2-cert.pem'),
  // Amount of keylog events depends on negotiated protocol
  // version, so force a specific one:
  minVersion: 'TLSv1.3',
  maxVersion: 'TLSv1.3',
}).listen(() => {
  const client = tls.connect({
    port: (server.address() as AddressInfo).port,
    rejectUnauthorized: false,
  });

  server.on('keylog', common.mustCall((line, tlsSocket) => {
    assert(Buffer.isBuffer(line));
    assert.strictEqual(tlsSocket.encrypted, true);
  }, 5));
  client.on('keylog', common.mustCall((line) => {
    assert(Buffer.isBuffer(line));
  }, 5));

  client.once('secureConnect', () => {
    server.close();
    client.end();
  });
});
