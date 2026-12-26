// Port of test/parallel/test-http2-zero-length-write.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";

import { Readable } from "native:stream";

function getSrc() {
  const chunks = [ '', 'asdf', '', 'foo', '', 'bar', '' ];
  return new Readable({
    read() {
      const chunk = chunks.shift();
      if (chunk !== undefined)
        this.push(chunk);
      else
        this.push(null);
    }
  });
}

const expect = 'asdffoobar';

const server = http2.createServer();
server.on('stream', common.mustCall((stream) => {
  let actual = '';
  stream.respond();
  stream.resume();
  stream.setEncoding('utf8');
  stream.on('data', (chunk: string) => actual += chunk);
  stream.on('end', common.mustCall(() => {
    getSrc().pipe(stream);
    assert.strictEqual(actual, expect);
  }));
}));

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  let actual = '';
  const req = client.request({ ':method': 'POST' });
  req.on('response', common.mustCall());
  req.setEncoding('utf8');
  req.on('data', (chunk: string) => actual += chunk);
  req.on('end', common.mustCall(() => {
    assert.strictEqual(actual, expect);
    server.close();
    client.close();
  }));
  getSrc().pipe(req);
}));
