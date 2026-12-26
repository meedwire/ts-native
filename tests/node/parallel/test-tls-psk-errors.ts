// Port of test/parallel/test-tls-psk-errors.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";

{
  // Check tlsClientError on invalid pskIdentityHint.

  const server = tls.createServer({
    ciphers: 'PSK+HIGH',
    pskCallback: () => {},
    pskIdentityHint: 'a'.repeat(512), // Too long identity hint.
  });
  server.on('tlsClientError', (err: { code: unknown; }) => {
    assert.ok(err instanceof Error);
    assert.strictEqual(err.code, 'ERR_TLS_PSK_SET_IDENTIY_HINT_FAILED');
    server.close();
  });
  server.listen(0, () => {
    const client = tls.connect({
      port: (server.address() as AddressInfo).port,
      ciphers: 'PSK+HIGH',
      checkServerIdentity: () => {},
      pskCallback: () => {},
    }, () => {});
    client.on('error', common.expectsError({ code: 'ECONNRESET' }));
  });
}
