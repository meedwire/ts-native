// Port of test/parallel/test-tls-set-default-ca-certificates-append-https-request.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// This tests appending certificates to existing defaults should work correctly
// with https.request().
import { console } from "native:console";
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

const bundledCerts = tls.getCACertificates('bundled');
const fixtureCert = fixtures.readKey('fake-startcom-root-cert.pem');
if (includesCert(bundledCerts, fixtureCert)) {
  common.skip('fake-startcom-root-cert is already in bundled certificates, skipping test');
}

// Test HTTPS connection fails with bundled CA, succeeds after adding custom CA
const server = https.createServer({
  cert: fixtures.readKey('agent8-cert.pem'),
  key: fixtures.readKey('agent8-key.pem'),
}, (req: IncomingMessage, res: ServerResponse) => {
  res.writeHead(200);
  res.end('success');
});

server.listen(0, common.mustCall(() => {
  const port = (server.address() as AddressInfo).port;

  // Set to bundled CA certificates - connection should fail
  tls.setDefaultCACertificates(bundledCerts);

  const req1 = https.request({
    hostname: 'localhost',
    port: port,
    path: '/',
    method: 'GET'
  }, common.mustNotCall('Should not succeed with bundled CA only'));

  req1.on('error', common.mustCall((err) => {
    console.log(err);
    // Should fail with certificate verification error
    assert.strictEqual(err.code, 'UNABLE_TO_VERIFY_LEAF_SIGNATURE');

    // Now add the fake-startcom-root-cert to bundled certs - connection should succeed
    tls.setDefaultCACertificates([...bundledCerts, fixtureCert]);

    const req2 = https.request({
      hostname: 'localhost',
      port: port,
      path: '/',
      method: 'GET'
    }, common.mustCall((res: IncomingMessage) => {
      assert.strictEqual(res.statusCode, 200);
      let data = '';
      res.on('data', (chunk) => data += chunk);
      res.on('end', common.mustCall(() => {
        assert.strictEqual(data, 'success');
        server.close();
      }));
    }));

    req2.on('error', common.mustNotCall('Should not error with correct CA added'));
    req2.end();
  }));

  req1.end();
}));
