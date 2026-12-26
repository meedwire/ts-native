// Port of test/parallel/test-http2-allow-http1.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the listen promise resolves with nothing.
import { setImmediate } from "native:timers";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import * as fixtures from "../common/fixtures.ts";
if (!common.hasCrypto) common.skip('missing crypto');

import assert from "native:assert";
import https from "native:https";
import http2 from "native:http2";

(async function main() {
  const server = http2.createSecureServer({
    key: fixtures.readKey('agent1-key.pem'),
    cert: fixtures.readKey('agent1-cert.pem'),
    allowHTTP1: true,
  });

  server.on(
    'request',
    common.mustCall((req: IncomingMessage, res: ServerResponse) => {
      res.writeHead(200);
      res.end();
    })
  );

  server.on(
    'close',
    common.mustCall()
  );

  await new Promise<void>((resolve) => server.listen(0, resolve));

  await new Promise((resolve) =>
    https.get(
      `https://localhost:${(server.address() as AddressInfo).port}`,
      {
        rejectUnauthorized: false,
        headers: { connection: 'keep-alive' },
      },
      resolve
    )
  );

  let serverClosed = false;
  setImmediate(
    common.mustCall(() => {
      assert.ok(serverClosed, 'server should been closed immediately');
    })
  );
  server.close(
    common.mustSucceed(() => {
      serverClosed = true;
    })
  );
})().then(common.mustCall());
