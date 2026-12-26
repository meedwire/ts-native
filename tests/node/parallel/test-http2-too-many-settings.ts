// Port of test/parallel/test-http2-too-many-settings.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the error is a system error (it has code).
// Tests that attempting to send too many non-acknowledged
// settings frames will result in an error
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import h2 from "native:http2";

const maxOutstandingSettings = 2;

function doTest(session: h2.ServerHttp2Session | h2.ClientHttp2Session) {
  session.on('error', common.expectsError({
    code: 'ERR_HTTP2_MAX_PENDING_SETTINGS_ACK',
    name: 'Error'
  }));
  for (let n = 0; n < maxOutstandingSettings; n++) {
    session.settings({ enablePush: false });
    assert.strictEqual(session.pendingSettingsAck, true);
  }
}

{
  const server = h2.createServer({ maxOutstandingSettings });
  server.on('stream', common.mustNotCall());
  server.once('session', common.mustCall((session) => doTest(session)));

  server.listen(0, common.mustCall(() => {
    const client = h2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
    client.on('error', common.mustCall((err) => {
      if ((err as import("native:net").ErrnoException).code !== 'ECONNRESET') {
        assert.strictEqual((err as import("native:net").ErrnoException).code, 'ERR_HTTP2_SESSION_ERROR');
        assert.strictEqual(err.message, 'Session closed with error code 2');
      }
    }));
    client.on('close', common.mustCall(() => server.close()));
  }));
}

{
  const server = h2.createServer();
  server.on('stream', common.mustNotCall());

  server.listen(0, common.mustCall(() => {
    const client = h2.connect(`http://localhost:${(server.address() as AddressInfo).port}`,
                              { maxOutstandingSettings });
    client.on('connect', () => doTest(client));
    client.on('close', () => server.close());
  }));
}
