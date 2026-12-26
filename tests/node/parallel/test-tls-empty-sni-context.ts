// Port of test/parallel/test-tls-empty-sni-context.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import { hasOpenSSL } from "../common/crypto.ts";
import assert from "native:assert";
import tls, { type SecureContext } from "native:tls";

const options: import("native:tls").TlsOptions = {
  SNICallback: (name, callback) => {
    callback(null, tls.createSecureContext());
  }
};

const server: import("native:tls").Server = tls.createServer(options, (c) => {
  assert.fail('Should not be called');
}).on('tlsClientError', common.mustCall((err, c) => {
  assert.match(err.message, /no suitable signature algorithm/i);
  server.close();
})).listen(0, common.mustCall(() => {
  const c = tls.connect({
    port: (server.address() as AddressInfo).port,
    rejectUnauthorized: false,
    servername: 'any.name'
  }, common.mustNotCall());

  c.on('error', common.mustCall((err) => {
    const expectedErr = hasOpenSSL(3, 2) ?
      'ERR_SSL_SSL/TLS_ALERT_HANDSHAKE_FAILURE' : 'ERR_SSL_SSLV3_ALERT_HANDSHAKE_FAILURE';
    assert.strictEqual(err.code, expectedErr);
  }));
}));
