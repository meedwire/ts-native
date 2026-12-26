// Port of test/parallel/test-http2-compat-serverresponse-end-after-statuses-without-body.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: pop() of the non-empty status list is a number.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import h2 from "native:http2";

// This test case ensures that calling of res.end after sending
// 204, 205 and 304 HTTP statuses will not cause an error
// See issue: https://github.com/nodejs/node/issues/21740

const {
  HTTP_STATUS_NO_CONTENT,
  HTTP_STATUS_RESET_CONTENT,
  HTTP_STATUS_NOT_MODIFIED
} = h2.constants;

const statusWithoutBody = [
  HTTP_STATUS_NO_CONTENT,
  HTTP_STATUS_RESET_CONTENT,
  HTTP_STATUS_NOT_MODIFIED,
];
const STATUS_CODES_COUNT = statusWithoutBody.length;

const server = h2.createServer(common.mustCall(function(req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) {
  res.writeHead(statusWithoutBody.pop()!);
  res.end();
}, STATUS_CODES_COUNT));

server.listen(0, common.mustCall(function() {
  const url = `http://localhost:${(server.address() as AddressInfo).port}`;
  const client: h2.ClientHttp2Session = h2.connect(url, common.mustCall(() => {
    let responseCount = 0;
    const closeAfterResponse = () => {
      if (STATUS_CODES_COUNT === ++responseCount) {
        client.destroy();
        server.close();
      }
    };

    for (let i = 0; i < STATUS_CODES_COUNT; i++) {
      const request: h2.ClientHttp2Stream = client.request();
      request.on('response', common.mustCall(closeAfterResponse));
    }

  }));
}));
