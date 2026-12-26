// Port of test/parallel/test-tls-set-default-ca-certificates-precedence-bundled.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// This tests that per-connection ca option overrides bundled default CA certificates.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto) common.skip('missing crypto');

import assert from "native:assert";
import https from "native:https";
import tls from "native:tls";
import * as fixtures from "../common/fixtures.ts";
import { includesCert } from "../common/tls.ts";

const server = https.createServer({
  cert: fixtures.readKey('agent8-cert.pem'),
  key: fixtures.readKey('agent8-key.pem'),
}, common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.writeHead(200);
  res.end('override works');
}, 1));

server.listen(0, common.mustCall(() => {
  const port = (server.address() as AddressInfo).port;
  const bundledCerts = tls.getCACertificates('bundled');
  const fakeStartcomCert = fixtures.readKey('fake-startcom-root-cert.pem');

  // Set default CA to bundled certs (which don't include fake-startcom-root-cert)
  tls.setDefaultCACertificates(bundledCerts);

  // Verify that fake-startcom-root-cert is not in default
  const defaultCerts = tls.getCACertificates('default');
  assert(!includesCert(defaultCerts, fakeStartcomCert));

  // Connection with per-connection ca should succeed despite wrong default
  const req = https.request({
    hostname: 'localhost',
    port: port,
    path: '/',
    method: 'GET',
    ca: [fakeStartcomCert] // This should override the bundled defaults
  }, common.mustCall((res: IncomingMessage) => {
    assert.strictEqual(res.statusCode, 200);
    let data = '';
    res.on('data', (chunk) => data += chunk);
    res.on('end', common.mustCall(() => {
      assert.strictEqual(data, 'override works');
      server.close();
    }));
  }));

  req.on('error', common.mustNotCall('Should not error with per-connection ca option'));
  req.end();
}));
