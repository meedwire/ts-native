// Port of test/parallel/test-http2-settings-unsolicited-ack.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import http2 from "native:http2";
import net from "native:net";
import * as http2util from "../common/http2.ts";
import Countdown from "../common/countdown.ts";

// Test that an unsolicited settings ack is ignored.

const kSettings = new http2util.SettingsFrame();
const kSettingsAck = new http2util.SettingsFrame(true);

const server = http2.createServer();
let client: Socket;

const countdown = new Countdown(3, () => {
  client.destroy();
  server.close();
});

server.on('stream', common.mustNotCall());
server.on('session', common.mustCall((session) => {
  session.on('remoteSettings', common.mustCall(() => countdown.dec()));
}));

server.listen(0, common.mustCall(() => {
  client = net.connect((server.address() as AddressInfo).port);

  // Ensures that the clients settings frames are not sent until the
  // servers are received, so that the first ack is actually expected.
  client.once('data', (chunk) => {
    // The very first chunk of data we get from the server should
    // be a settings frame.
    assert.deepStrictEqual(chunk.slice(0, 9), kSettings.data);
    // The first ack is expected.
    client.write(kSettingsAck.data, () => countdown.dec());
    // The second one is not and will be ignored.
    client.write(kSettingsAck.data, () => countdown.dec());
  });

  client.on('connect', common.mustCall(() => {
    client.write(http2util.kClientMagic);
    client.write(kSettings.data);
  }));
}));
