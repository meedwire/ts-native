// Port of test/parallel/test-http2-max-settings.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import http2 from "native:http2";

const server = http2.createServer({ maxSettings: 1 });

// TODO(@jasnell): There is still a session event
// emitted on the server side but it will be destroyed
// immediately after creation and there will be no
// stream created.
server.on('session', common.mustCall((session) => {
  session.on('stream', common.mustNotCall());
  session.on('remoteSettings', common.mustNotCall());
}, 2));
server.on('stream', common.mustNotCall());

server.listen(0, common.mustCall(() => {
  // Specify two settings entries when a max of 1 is allowed.
  // Connection should error immediately.
  const client = http2.connect(
    `http://localhost:${(server.address() as AddressInfo).port}`, {
      settings: {
        // The actual settings values do not matter.
        headerTableSize: 1000,
        enablePush: false,
      },
    });

  client.on('error', common.mustCall((err) => {
    // The same but with custom settings
    const client2 = http2.connect(
      `http://localhost:${(server.address() as AddressInfo).port}`, {
        settings: {
        // The actual settings values do not matter.
          headerTableSize: 1000,
          customSettings: {
            0x14: 45
          }
        },
      });

    client2.on('error', common.mustCall(() => {
      server.close();
    }));
  }));


}));
