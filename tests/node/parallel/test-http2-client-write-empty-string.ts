// Port of test/parallel/test-http2-client-write-empty-string.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the 'data' chunks of the stream are Buffers.
import "native:string";
import type { Buffer } from "native:buffer";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import http2 from "native:http2";

for (const chunkSequence of [
  [ '' ],
  [ '', '' ],
]) {
  const server = http2.createServer();
  server.on('stream', common.mustCall((stream, headers, flags) => {
    stream.respond({ 'content-type': 'text/html' });

    let data = '';
    stream.on('data', common.mustNotCall((chunk: Buffer) => {
      data += chunk.toString();
    }));
    stream.on('end', common.mustCall(() => {
      stream.end(`"${data}"`);
    }));
  }));

  server.listen(0, common.mustCall(() => {
    const port = (server.address() as AddressInfo).port;
    const client = http2.connect(`http://localhost:${port}`);

    const req = client.request({
      ':method': 'POST',
      ':path': '/'
    });

    req.on('response', common.mustCall((headers) => {
      assert.strictEqual(headers[':status'], 200);
      assert.strictEqual(headers['content-type'], 'text/html');
    }));

    let data = '';
    req.setEncoding('utf8');
    req.on('data', common.mustCallAtLeast((d: string) => data += d));
    req.on('end', common.mustCall(() => {
      assert.strictEqual(data, '""');
      server.close();
      client.close();
    }));

    for (const chunk of chunkSequence)
      req.write(chunk);
    req.end();
  }));
}
