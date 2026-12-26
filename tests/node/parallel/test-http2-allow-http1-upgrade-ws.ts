// Port of test/parallel/test-http2-allow-http1-upgrade-ws.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: internal/deps/undici/undici.
// Flags: --expose-internals
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import * as fixtures from "../common/fixtures.ts";
if (!common.hasCrypto) common.skip('missing crypto');

import http2 from "native:http2";

const undici = require('internal/deps/undici/undici');
import WebSocketServer from "../common/websocket-server.ts";

(async function main() {
  const server = http2.createSecureServer({
    key: fixtures.readKey('agent1-key.pem'),
    cert: fixtures.readKey('agent1-cert.pem'),
    allowHTTP1: true,
  });

  server.on('request', common.mustNotCall());
  new WebSocketServer({ server }); // Handles websocket 'upgrade' events

  await new Promise((resolve) => server.listen(0, resolve));

  await new Promise((resolve, reject) => {
    const ws = new WebSocket(`wss://localhost:${(server.address() as AddressInfo).port}`, {
      dispatcher: new undici.EnvHttpProxyAgent({
        connect: { rejectUnauthorized: false }
      })
    });
    ws.addEventListener('open', common.mustCall(() => {
      ws.close();
      resolve();
    }));
    ws.addEventListener('error', reject);
  });

  server.close();
})().then(common.mustCall());
