// Port of test/parallel/test-http2-close-while-writing.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: a stream 'data' listener's this is the stream.
// https://github.com/nodejs/node/issues/33156
import process from "native:process";
import { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import * as fixtures from "../common/fixtures.ts";

if (!common.hasCrypto) {
  common.skip('missing crypto');
}

import http2 from "native:http2";

const key = fixtures.readKey('agent8-key.pem', 'binary');
const cert = fixtures.readKey('agent8-cert.pem', 'binary');
const ca = fixtures.readKey('fake-startcom-root-cert.pem', 'binary');

const server = http2.createSecureServer({
  key,
  cert,
  maxSessionMemory: 1000
});

let client_stream: { destroy: () => void; on: (arg0: string, arg1: (this: unknown) => void) => void; resume: () => void; write: (arg0: Buffer) => void; };

server.on('session', common.mustCall(function(session) {
  session.on('stream', common.mustCall(function(stream) {
    stream.resume();
    stream.on('data', function(this: import("native:http2").ServerHttp2Stream) {
      this.write(Buffer.alloc(1));
      process.nextTick(() => client_stream.destroy());
    });
  }));
}));

server.listen(0, function() {
  const client = http2.connect(`https://localhost:${(server.address() as AddressInfo).port}`, {
    ca,
    maxSessionMemory: 1000
  });
  client_stream = client.request({ ':method': 'POST' });
  client_stream.on('close', common.mustCall(() => {
    client.close();
    server.close();
  }));
  client_stream.resume();
  client_stream.write(Buffer.alloc(64 * 1024));
});
