// Port of test/parallel/test-https-request-arguments.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { URL } from "native:url";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import * as fixtures from "../common/fixtures.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');
import https from "native:https";

const options = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem'),
  ca: fixtures.readKey('ca1-cert.pem')
};

// Test providing both a url and options, with the options partially
// replacing address and port portions of the URL provided.
{
  const server = https.createServer(
    options,
    common.mustCall((req: IncomingMessage, res: ServerResponse) => {
      assert.strictEqual(req.url, '/testpath');
      res.end();
      server.close();
    })
  );

  server.listen(
    0,
    common.mustCall(() => {
      https.get(
        'https://example.com/testpath',

        {
          hostname: 'localhost',
          port: (server.address() as AddressInfo).port,
          rejectUnauthorized: false
        },

        common.mustCall((res: IncomingMessage) => {
          res.resume();
        })
      );
    })
  );
}
