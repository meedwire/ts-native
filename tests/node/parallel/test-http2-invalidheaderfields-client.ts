// Port of test/parallel/test-http2-invalidheaderfields-client.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto) { common.skip('missing crypto'); }
import assert from "native:assert";
import http2 from "native:http2";

const server1 = http2.createServer();

server1.listen(0, common.mustCall(() => {
  const session = http2.connect(`http://localhost:${(server1.address() as AddressInfo).port}`);
  // Check for req headers
  assert.throws(() => {
    session.request({ 'no underscore': 123 });
  }, {
    code: 'ERR_INVALID_HTTP_TOKEN'
  });
  session.close();
  server1.close();
}));

const server2 = http2.createServer(common.mustCall((req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) => {
  // check for setHeader
  assert.throws(() => {
    res.setHeader('x y z', 123);
  }, {
    code: 'ERR_INVALID_HTTP_TOKEN'
  });
  res.end();
}));

server2.listen(0, common.mustCall(() => {
  const session = http2.connect(`http://localhost:${(server2.address() as AddressInfo).port}`);
  const req = session.request();
  req.on('end', common.mustCall(() => {
    session.close();
    server2.close();
  }));
}));

const server3 = http2.createServer(common.mustCall((req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) => {
  // check for writeHead
  assert.throws(common.mustCall(() => {
    res.writeHead(200, {
      'an invalid header': 123
    });
  }), {
    code: 'ERR_INVALID_HTTP_TOKEN'
  });
  res.end();
}));

server3.listen(0, common.mustCall(() => {
  const session = http2.connect(`http://localhost:${(server3.address() as AddressInfo).port}`);
  const req = session.request();
  req.on('end', common.mustCall(() => {
    server3.close();
    session.close();
  }));
}));
