// Port of test/parallel/test-http2-server-timeout.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setTimeout } from "native:timers";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import http2, { type Http2Server, type ServerHttp2Session } from "native:http2";

function testServerTimeout(setTimeoutFn: (server: Http2Server) => void) {
  const server = http2.createServer();
  setTimeoutFn(server);

  const onServerTimeout = common.mustCall((session: ServerHttp2Session) => {
    session.close();
  });

  server.on('stream', common.mustNotCall());
  server.once('timeout', onServerTimeout);

  server.listen(0, common.mustCall(() => {
    const url = `http://localhost:${(server.address() as AddressInfo).port}`;
    const client = http2.connect(url);
    client.on('close', common.mustCall(() => {
      const client2 = http2.connect(url);
      client2.on('close', common.mustCall(() => server.close()));
    }));
  }));
}

const timeout = common.platformTimeout(50);
testServerTimeout((server) => server.setTimeout(timeout));
testServerTimeout((server) => server.timeout = timeout);
