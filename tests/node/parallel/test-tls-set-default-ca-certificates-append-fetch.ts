// Port of test/parallel/test-tls-set-default-ca-certificates-append-fetch.mjs (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the rejection validator gets fetch's TypeError, whose cause is the TLS error.
// Flags: --no-use-system-ca
// This tests appending certificates to existing defaults should work correctly
// with fetch.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import { once } from "native:events";
import * as fixtures from "../common/fixtures.ts";
import assert from "native:assert";

if (!common.hasCrypto) common.skip('missing crypto');

const { includesCert } = await import("../common/tls.ts");
const { default: https } = await import("native:https");
const { default: tls } = await import("native:tls");

const bundledCerts = tls.getCACertificates('bundled');
const fixtureCert = fixtures.readKey('fake-startcom-root-cert.pem');
if (includesCert(bundledCerts, fixtureCert)) {
  common.skip('fake-startcom-root-cert is already in bundled certificates, skipping test');
}

// Test HTTPS connection fails with bundled CA, succeeds after adding custom CA
const server = https.createServer({
  cert: fixtures.readKey('agent8-cert.pem'),
  key: fixtures.readKey('agent8-key.pem'),
}, common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.writeHead(200);
  res.end('hello world');
}, 1));
server.listen(0);
await once(server, 'listening');
const url = `https://localhost:${(server.address() as AddressInfo).port}/hello-world`;

// First attempt should fail without custom CA.
await assert.rejects(
  fetch(url),
  (err: TypeError & { cause: { code?: string } }) => {
    assert.strictEqual(err.cause.code, 'UNABLE_TO_VERIFY_LEAF_SIGNATURE');
    return true;
  },
);

// Now enable custom CA certificate.
tls.setDefaultCACertificates([fixtureCert]);

// Second attempt should succeed.
const response = await fetch(url);
assert.strictEqual(response.status, 200);
const text = await response.text();
assert.strictEqual(text, 'hello world');

server.close();
