// Port of test/parallel/test-http2-connect-tls-with-delay.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Flags: --expose-internals
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import http2 from "native:http2";
import tls from "native:tls";
import * as fixtures from "../common/fixtures.ts";

const serverOptions = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem')
};

const server = http2.createSecureServer(serverOptions, (req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) => {
  res.end();
});

server.listen(0, '127.0.0.1', common.mustCall(() => {
  const options = {
    ALPNProtocols: ['h2'],
    host: '127.0.0.1',
    servername: 'localhost',
    port: (server.address() as AddressInfo).port,
    rejectUnauthorized: false
  };

  const socket = tls.connect(options, async () => {
    socket.once('readable', () => {
      const client = http2.connect(
        'https://localhost:' + (server.address() as AddressInfo).port,
        { ...options, createConnection: () => socket }
      );

      client.once('remoteSettings', common.mustCall(() => {
        const req = client.request({
          ':path': '/'
        });
        req.on('data', () => req.resume());
        req.on('end', common.mustCall(() => {
          client.close();
          req.close();
          server.close();
        }));
        req.end();
      }));
    });
  });
}));
