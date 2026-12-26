// Port of test/parallel/test-http-request-arguments.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { URL } from "native:url";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

// Test providing both a url and options, with the options partially
// replacing address and port portions of the URL provided.
{
  const server: import("native:http").Server = http.createServer(
    common.mustCall((req: IncomingMessage, res: ServerResponse) => {
      assert.strictEqual(req.url, '/testpath');
      res.end();
      server.close();
    })
  );
  server.listen(
    0,
    common.mustCall(() => {
      http.get(
        'http://example.com/testpath',
        { hostname: 'localhost', port: (server.address() as AddressInfo).port },
        common.mustCall((res: IncomingMessage) => {
          res.resume();
        })
      );
    })
  );
}
