// Port of test/parallel/test-http2-ping-settings-heapdump.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import http2 from "native:http2";
import v8 from "native:v8";

// Regression test for https://github.com/nodejs/node/issues/28088:
// Verify that Http2Settings and Http2Ping objects don't reference the session
// after it is destroyed, either because they are detached from it or have been
// destroyed themselves.

for (const variant of ['ping', 'settings']) {
  const server = http2.createServer();
  server.on('session', common.mustCall((session) => {
    if (variant === 'ping') {
      session.ping(common.expectsError({
        code: 'ERR_HTTP2_PING_CANCEL'
      }));
    } else {
      session.settings(undefined, common.mustNotCall());
    }

    session.on('close', common.mustCall(() => {
      v8.getHeapSnapshot().resume();
      server.close();
    }));
    session.destroy();
  }));

  server.listen(0, common.mustCall(() => {
    const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`, common.mustCall());
    client.on('error', (err: { code: string; }) => {
      // We destroy the session so it's possible to get ECONNRESET here.
      if (err.code !== 'ECONNRESET')
        throw err;
    });
  }));
}
