// Port of test/parallel/test-http2-malformed-altsvc.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import http2 from "native:http2";
import net from "native:net";
import * as h2test from "../common/http2.ts";

const server = http2.createServer();
server.on('stream', common.mustNotCall());

const settings = new h2test.SettingsFrame();
const settingsAck = new h2test.SettingsFrame(true);
const altsvc = new h2test.AltSvcFrame((1 << 14) + 1);

server.listen(0, () => {
  const client: import("native:net").Socket = net.connect((server.address() as AddressInfo).port, () => {
    client.write(h2test.kClientMagic, () => {
      client.write(settings.data, () => {
        client.write(settingsAck.data);
        // Prior to nghttp2 1.31.1, sending this malformed altsvc frame
        // would cause a segfault. This test is successful if a segfault
        // does not occur.
        client.write(altsvc.data, common.mustCall(() => {
          client.destroy();
        }));
      });
    });
  });

  // An error may or may not be emitted on the client side, we don't care
  // either way if it is, but we don't want to die if it is.
  client.on('error', () => {});
  client.on('close', common.mustCall(() => server.close()));
  client.resume();
});
