// Port of test/parallel/test-http-response-add-header-after-sent.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  res.setHeader('header1', 1);
  res.write('abc');
  assert.throws(
    () => res.setHeader('header2', 2),
    {
      code: 'ERR_HTTP_HEADERS_SENT',
      name: 'Error',
      message: 'Cannot set headers after they are sent to the client'
    }
  );
  res.end();
});

server.listen(0, () => {
  http.get({ port: (server.address() as AddressInfo).port }, () => {
    server.close();
  });
});
