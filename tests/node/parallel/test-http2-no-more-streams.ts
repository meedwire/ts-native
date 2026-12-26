// Port of test/parallel/test-http2-no-more-streams.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import http2 from "native:http2";
import Countdown from "../common/countdown.ts";

const server = http2.createServer();
server.on('stream', (stream) => {
  stream.respond();
  stream.end('ok');
});

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  const nextID = 2 ** 31 - 1;

  client.on('connect', () => {
    client.setNextStreamID(nextID);

    assert.strictEqual(client.state.nextStreamID, nextID);

    const countdown = new Countdown(2, () => {
      server.close();
      client.close();
    });

    {
      // This one will be ok
      const req = client.request();
      assert.strictEqual(req.id, nextID);

      req.on('error', common.mustNotCall());
      req.resume();
      req.on('end', () => countdown.dec());
    }

    {
      // This one will error because there are no more stream IDs available
      const req = client.request();
      req.on('error', common.expectsError({
        code: 'ERR_HTTP2_OUT_OF_STREAMS',
        name: 'Error',
        message:
          'No stream ID is available because maximum stream ID has been reached'
      }));
      req.on('error', () => countdown.dec());
    }
  });
}));
