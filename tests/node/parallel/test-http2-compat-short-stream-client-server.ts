// Port of test/parallel/test-http2-compat-short-stream-client-server.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setTimeout } from "native:timers";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";
import { Readable } from "native:stream";

const server = http2.createServer(common.mustCall((req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) => {
  res.setHeader('content-type', 'text/html');
  const input = new Readable({
    read() {
      this.push('test');
      this.push(null);
    }
  });
  input.pipe(res);
}));

server.listen(0, common.mustCall(() => {
  const port = (server.address() as AddressInfo).port;
  const client = http2.connect(`http://localhost:${port}`);

  const req = client.request();

  req.on('response', common.mustCall((headers) => {
    assert.strictEqual(headers[':status'], 200);
    assert.strictEqual(headers['content-type'], 'text/html');
  }));

  let data = '';

  const notCallClose = common.mustNotCall();

  setTimeout(() => {
    req.setEncoding('utf8');
    req.removeListener('close', notCallClose);
    req.on('close', common.mustCall(() => {
      server.close();
      client.close();
    }));
    req.on('data', common.mustCallAtLeast((d: string) => data += d));
    req.on('end', common.mustCall(() => {
      assert.strictEqual(data, 'test');
    }));
  }, common.platformTimeout(100));

  req.on('close', notCallClose);
}));
