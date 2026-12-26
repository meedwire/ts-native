// Port of test/parallel/test-tls-set-default-ca-certificates-precedence-empty.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// This tests that per-connection ca option overrides empty default CA certificates
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto) common.skip('missing crypto');

import assert from "native:assert";
import https from "native:https";
import tls from "native:tls";
import * as fixtures from "../common/fixtures.ts";

const server = https.createServer({
  cert: fixtures.readKey('agent8-cert.pem'),
  key: fixtures.readKey('agent8-key.pem'),
}, common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.writeHead(200);
  res.end('per-connection ca works');
}, 1));

server.listen(0, common.mustCall(() => {
  const port = (server.address() as AddressInfo).port;
  const fakeStartcomCert = fixtures.readKey('fake-startcom-root-cert.pem');

  // Set default CA to empty array - connections should normally fail
  tls.setDefaultCACertificates([]);

  // Verify that default CA is empty
  const defaultCerts = tls.getCACertificates('default');
  assert.deepStrictEqual(defaultCerts, []);

  // Connection with per-connection ca option should succeed despite empty default
  const req = https.request({
    hostname: 'localhost',
    port: port,
    path: '/',
    method: 'GET',
    ca: [fakeStartcomCert] // This should override the empty default
  }, common.mustCall((res: IncomingMessage) => {
    assert.strictEqual(res.statusCode, 200);
    let data = '';
    res.on('data', (chunk) => data += chunk);
    res.on('end', common.mustCall(() => {
      assert.strictEqual(data, 'per-connection ca works');
      server.close();
    }));
  }));

  req.on('error', common.mustNotCall('Should not error with per-connection ca option'));
  req.end();
}));
