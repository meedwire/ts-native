// Port of test/parallel/test-http2-server-close-callback.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import Countdown from "../common/countdown.ts";
import http2 from "native:http2";

const server = http2.createServer();

let session: http2.ServerHttp2Session;

const countdown = new Countdown(2, () => {
  server.close(common.mustSucceed());
  session.close();
});

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  client.on('connect', common.mustCall(() => countdown.dec()));
}));

server.on('session', common.mustCall((s) => {
  session = s;
  countdown.dec();
}));
