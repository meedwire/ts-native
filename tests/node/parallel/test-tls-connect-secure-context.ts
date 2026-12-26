// Port of test/parallel/test-tls-connect-secure-context.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import { assert, connect, keys, tls } from "../common/fixtures-tls-connect.ts";
import "../common/index.ts";

// Verify connection with explicitly created client SecureContext.

import * as fixtures from "../common/fixtures.ts";

connect({
  client: {
    servername: 'agent1',
    secureContext: tls.createSecureContext({
      ca: keys.agent1.ca,
    }),
  },
  server: {
    cert: keys.agent1.cert,
    key: keys.agent1.key,
  },
}, function(err, pair, cleanup) {
  assert.ifError(err);
  return cleanup();
});

connect({
  client: {
    servername: 'agent1',
    secureContext: tls.createSecureContext({
      ca: keys.agent1.ca,
      ciphers: null,
      clientCertEngine: null,
      crl: null,
      dhparam: null,
      passphrase: null,
      pfx: null,
      privateKeyIdentifier: null,
      privateKeyEngine: null,
      sessionIdContext: null,
      sessionTimeout: null,
      sigalgs: null,
      ticketKeys: null,
    }),
  },
  server: {
    cert: keys.agent1.cert,
    key: keys.agent1.key,
  },
}, function(err, pair, cleanup) {
  assert.ifError(err);
  return cleanup();
});
