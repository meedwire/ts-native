// Port of test/parallel/test-http2-socket-proxy-handler-for-has.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { console } from "native:console";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto) {
  common.skip('missing crypto');
}

import * as fixtures from "../common/fixtures.ts";
import assert from "native:assert";
import http2 from "native:http2";

const serverOptions = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem')
};
const server = http2.createSecureServer(serverOptions, common.mustCall(
  (req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) => {
    const request = req;
    assert.strictEqual(request.socket.encrypted, true);
    assert.ok('encrypted' in request.socket);
    res.end();
  }
));
server.listen(common.mustCall(() => {
  const port = (server.address() as AddressInfo).port;
  const client = http2.connect('https://localhost:' + port, {
    ca: fixtures.readKey('agent1-cert.pem'),
    rejectUnauthorized: false
  });
  const req = client.request({});
  req.on('response', common.mustCall((headers, flags) => {
    console.log(headers);
    server.close(common.mustCall());
  }));
  req.on('end', common.mustCall(() => {
    client.close();
  }));
  req.end();
}));
