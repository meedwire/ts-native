// Port of test/parallel/test-tls-ip-servername-deprecation.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import * as fixtures from "../common/fixtures.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import tls from "native:tls";

// This test expects `tls.connect()` to emit a warning when
// `servername` of options is an IP address.
common.expectWarning(
  'DeprecationWarning',
  'Setting the TLS ServerName to an IP address is not permitted by ' +
  'RFC 6066. This will be ignored in a future version.',
  'DEP0123'
);

{
  const options = {
    key: fixtures.readKey('agent1-key.pem'),
    cert: fixtures.readKey('agent1-cert.pem')
  };

  const server = tls.createServer(options, function(s: { end: (arg0: string) => void; }) {
    s.end('hello');
  }).listen(0, function() {
    const client = tls.connect({
      port: (this.address() as AddressInfo).port,
      rejectUnauthorized: false,
      servername: '127.0.0.1',
    }, function() {
      client.end();
    });
  });

  server.on('connection', common.mustCall(function(socket: Socket) {
    server.close();
  }));
}
