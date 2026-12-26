// Port of test/parallel/test-http2-connect-method-extended-cant-turn-off.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";

const settings = { enableConnectProtocol: true };
const server = http2.createServer({ settings });
server.on('stream', common.mustNotCall());
server.on('session', common.mustCall((session) => {
  // This will force the connection to close because once extended connect
  // is on, it cannot be turned off. The server is behaving badly.
  session.settings({ enableConnectProtocol: false });
}));

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  client.on('remoteSettings', common.mustCall((settings) => {
    assert(settings.enableConnectProtocol);
    const req = client.request({
      ':method': 'CONNECT',
      ':protocol': 'foo'
    });
    req.on('error', common.mustCall(() => {
      server.close();
    }));
  }));

  client.on('error', common.expectsError({
    code: 'ERR_HTTP2_ERROR',
    name: 'Error',
    message: 'Protocol error'
  }));
}));
