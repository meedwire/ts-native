// Port of test/parallel/test-http-response-remove-header-after-sent.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: the call that passes an invalid argument on purpose is marked @ts-expect-error.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  // @ts-expect-error: an extra argument, as in the Node test
  res.removeHeader('header1', 1);
  res.write('abc');
  assert.throws(
    // @ts-expect-error: an extra argument, as in the Node test
    () => res.removeHeader('header2', 2),
    {
      code: 'ERR_HTTP_HEADERS_SENT',
      name: 'Error',
      message: 'Cannot remove headers after they are sent to the client'
    }
  );
  res.end();
});

server.listen(0, () => {
  http.get({ port: (server.address() as AddressInfo).port }, () => {
    server.close();
  });
});
