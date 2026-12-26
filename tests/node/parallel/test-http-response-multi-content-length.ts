// Port of test/parallel/test-http-response-multi-content-length.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: the call that passes an invalid argument on purpose is marked @ts-expect-error.
import "native:string";
import type { IncomingMessage, Server, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";
import assert from "native:assert";

// TODO(@jasnell) At some point this should be refactored as the API should not
// be allowing users to set multiple content-length values in the first place.

function test(server: Server) {
  server.listen(0, common.mustCall(() => {
    http.get(
      { port: (server.address() as AddressInfo).port },
      () => { assert.fail('Client allowed multiple content-length headers.'); }
    ).on('error', common.mustCall((err) => {
      assert.ok(err.message.startsWith('Parse Error'), err.message);
      assert.strictEqual(err.code, 'HPE_UNEXPECTED_CONTENT_LENGTH');
      server.close();
    }));
  }));
}

// Test adding an extra content-length header using setHeader().
{
  const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    // @ts-expect-error: numeric content-length values (the test checks the error)
    res.setHeader('content-length', [2, 1]);
    res.end('k');
  });

  test(server);
}

// Test adding an extra content-length header using writeHead().
{
  const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    // @ts-expect-error: numeric content-length values (the test checks the error)
    res.writeHead(200, { 'content-length': [1, 2] });
    res.end('ok');
  });

  test(server);
}
