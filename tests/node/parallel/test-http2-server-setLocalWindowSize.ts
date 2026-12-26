// Port of test/parallel/test-http2-server-setLocalWindowSize.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import http2 from "native:http2";

const server = http2.createServer();
server.on('stream', common.mustCall((stream) => {
  stream.respond();
  stream.end('ok');
}));
server.on('session', common.mustCall((session) => {
  const windowSize = 2 ** 20;
  const defaultSetting = http2.getDefaultSettings();
  session.setLocalWindowSize(windowSize);

  assert.strictEqual(session.state.effectiveLocalWindowSize, windowSize);
  assert.strictEqual(session.state.localWindowSize, windowSize);
  assert.strictEqual(
    session.state.remoteWindowSize,
    defaultSetting.initialWindowSize
  );
}));

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);

  const req = client.request();
  req.resume();
  req.on('close', common.mustCall(() => {
    client.close();
    server.close();
  }));
}));
