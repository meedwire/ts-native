// Port of test/parallel/test-http2-invalidheaderfield.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto) { common.skip('missing crypto'); }

// Check for:
// Spaced headers
// Pseudo headers
// Capitalized headers

import http2 from "native:http2";
import { throws } from "native:assert";

{
  const server = http2.createServer(common.mustCall((req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) => {
    throws(() => {
      res.setHeader(':path', '/');
    }, {
      code: 'ERR_HTTP2_PSEUDOHEADER_NOT_ALLOWED'
    });
    throws(() => {
      res.setHeader('t est', 123);
    }, {
      code: 'ERR_INVALID_HTTP_TOKEN'
    });
    res.setHeader('TEST', 123);
    res.setHeader('test_', 123);
    res.setHeader(' test', 123);
    res.end();
  }));

  server.listen(0, common.mustCall(() => {
    const session = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
    session.request({ 'test_': 123, 'TEST': 123 })
      .on('end', common.mustCall(() => {
        session.close();
        server.close();
      }));
  }));
}

{
  const server = http2.createServer();
  server.listen(0, common.mustCall(() => {
    const session = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
    throws(() => {
      session.request({ 't est': 123 });
    }, {
      code: 'ERR_INVALID_HTTP_TOKEN'
    });
    session.close();
    server.close();
  }));
}

{
  const server = http2.createServer();
  server.listen(0, common.mustCall(() => {
    const session = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
    throws(() => {
      session.request({ ' test': 123 });
    }, {
      code: 'ERR_INVALID_HTTP_TOKEN'
    });
    session.close();
    server.close();
  }));
}

{
  const server = http2.createServer();
  server.listen(0, common.mustCall(() => {
    const session = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
    throws(() => {
      session.request({ ':test': 123 });
    }, {
      code: 'ERR_HTTP2_INVALID_PSEUDOHEADER'
    });
    session.close();
    server.close();
  }));
}
