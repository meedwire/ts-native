// Port of test/parallel/test-http2-misbehaving-multiplex.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: internal/http2/util.
// Flags: --expose-internals
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";

if (!common.hasCrypto)
  common.skip('missing crypto');

import h2 from "native:http2";
import net from "native:net";
const { NghttpError } = require('internal/http2/util');
import * as h2test from "../common/http2.ts";
let client: Socket;

const server = h2.createServer();
server.on('stream', common.mustCall((stream) => {
  stream.respond();

  if (stream.id === 3) {
    stream.on('close', () => {
      // A second Stream ID 1 frame should fail.
      // This will cause an error to occur because the client is
      // attempting to reuse an already closed stream. This must
      // cause the server session to be torn down.
      client.write(id1.data);
      // This Stream ID 5 frame will never make it to the server.
      client.write(id5.data);
    });
    stream.end('ok');
  } else {
    stream.on('error', common.expectsError({
      code: 'ERR_HTTP2_ERROR',
      constructor: NghttpError,
      message: 'Stream was already closed or invalid'
    }));
  }

  // Stream ID 5 should never reach the server
  assert.notStrictEqual(stream.id, 5);

}, 2));

server.on('session', common.mustCall((session) => {
  session.on('error', common.expectsError({
    code: 'ERR_HTTP2_ERROR',
    constructor: NghttpError,
    message: 'Stream was already closed or invalid'
  }));
}));

const settings = new h2test.SettingsFrame();
const settingsAck = new h2test.SettingsFrame(true);
// HeadersFrame(id, payload, padding, END_STREAM)
const id1 = new h2test.HeadersFrame(1, h2test.kFakeRequestHeaders, 0, true);
const id3 = new h2test.HeadersFrame(3, h2test.kFakeRequestHeaders, 0, true);
const id5 = new h2test.HeadersFrame(5, h2test.kFakeRequestHeaders, 0, true);

server.listen(0, () => {
  client = net.connect((server.address() as AddressInfo).port, () => {
    client.write(h2test.kClientMagic, () => {
      client.write(settings.data, () => {
        client.write(settingsAck.data);
        // Stream ID 1 frame will make it OK.
        client.write(id1.data, () => {
          // Stream ID 3 frame will make it OK.
          client.write(id3.data);
        });
      });
    });
  });

  // An error may or may not be emitted on the client side, we don't care
  // either way if it is, but we don't want to die if it is.
  client.on('error', () => {});
  client.on('close', common.mustCall(() => server.close()));
  client.resume();
});
