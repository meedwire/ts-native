// Port of test/parallel/test-http2-buffersize.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo } from "native:net";
import { mustCall, mustSucceed, hasCrypto, skip } from "../common/index.ts";
if (!hasCrypto)
  skip('missing crypto');
import assert from "native:assert";
import { createServer, connect, type ClientHttp2Session } from "native:http2";
import Countdown from "../common/countdown.ts";

// This test ensures that `bufferSize` of Http2Session and Http2Stream work
// as expected.
{
  const kSockets = 2;
  const kTimes = 10;
  const kBufferSize = 30;
  const server = createServer();

  let client: ClientHttp2Session;
  const countdown = new Countdown(kSockets, () => {
    client.close();
    server.close();
  });

  server.on('stream', mustCall((stream) => {
    stream.on('data', mustCall());
    stream.on('end', mustCall());
    stream.on('close', mustCall(() => {
      countdown.dec();
    }));
  }, kSockets));

  server.listen(0, mustCall(() => {
    const authority = `http://localhost:${(server.address() as AddressInfo).port}`;
    client = connect(authority);

    client.once('connect', mustCall());

    for (let j = 0; j < kSockets; j += 1) {
      const stream = client.request({ ':method': 'POST' });
      stream.on('data', () => {});

      for (let i = 0; i < kTimes; i += 1) {
        stream.write(Buffer.allocUnsafe(kBufferSize), mustSucceed());
        const expectedSocketBufferSize = kBufferSize * (i + 1);
        assert.strictEqual(stream.bufferSize, expectedSocketBufferSize);
      }
      stream.end();
      stream.close();
    }
  }));
}
