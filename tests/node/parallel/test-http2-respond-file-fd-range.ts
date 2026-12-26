// Port of test/parallel/test-http2-respond-file-fd-range.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: computed header keys [HTTP2_HEADER_X] are written as the constant's value (the same key).
// Adaptation: the statCheck callback parameters are annotated with the types of the statCheck option (mustCall hides the contextual type).
// Tests the ability to minimally request a byte range with respondWithFD
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import * as fixtures from "../common/fixtures.ts";
import http2 from "native:http2";
import type { OutgoingHttpHeaders, StatOptions } from "native:http2";
import assert from "native:assert";
import fs from "native:fs";
import type { Stats } from "native:fs";
import Countdown from "../common/countdown.ts";

const {
  HTTP2_HEADER_CONTENT_TYPE,
  HTTP2_HEADER_CONTENT_LENGTH
} = http2.constants;

const fname = fixtures.path('printA.js');
const data = fs.readFileSync(fname);
const fd = fs.openSync(fname, 'r');

// Note: this is not anywhere close to a proper implementation of the range
// header.
function getOffsetLength(range: string | undefined) {
  if (range === undefined)
    return [0, -1];
  const r = /bytes=(\d+)-(\d+)/.exec(range);
  return [+r![1], +r![2] - +r![1]];
}

const server = http2.createServer();
server.on('stream', (stream, headers: { range: string | undefined; }) => {

  const [ offset, length ] = getOffsetLength(headers.range);

  stream.respondWithFD(fd, {
    'content-type': 'text/plain'
  }, {
    statCheck: common.mustCall((stat: Stats, headers: OutgoingHttpHeaders, options: StatOptions) => {
      assert.strictEqual(options.length, length);
      assert.strictEqual(options.offset, offset);
      headers['content-length'] =
        Math.min(options.length, stat.size - offset);
    }),
    offset: offset,
    length: length
  });
});
server.on('close', common.mustCall(() => fs.closeSync(fd)));

server.listen(0, () => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);

  const countdown = new Countdown(2, () => {
    client.close();
    server.close();
  });

  {
    const req = client.request({ range: 'bytes=8-11' });

    req.on('response', common.mustCall((headers) => {
      assert.strictEqual(headers['content-type'], 'text/plain');
      assert.strictEqual(+headers['content-length']!, 3);
    }));
    req.setEncoding('utf8');
    let check = '';
    req.on('data', (chunk: string) => check += chunk);
    req.on('end', common.mustCall(() => {
      assert.strictEqual(check, data.toString('utf8', 8, 11));
    }));
    req.on('close', common.mustCall(() => countdown.dec()));
    req.end();
  }

  {
    const req = client.request({ range: 'bytes=8-28' });

    req.on('response', common.mustCall((headers) => {
      assert.strictEqual(headers['content-type'], 'text/plain');
      assert.strictEqual(+headers['content-length']!, 9);
    }));
    req.setEncoding('utf8');
    let check = '';
    req.on('data', (chunk: string) => check += chunk);
    req.on('end', common.mustCall(() => {
      assert.strictEqual(check, data.toString('utf8', 8, 28));
    }));
    req.on('close', common.mustCall(() => countdown.dec()));
    req.end();
  }

});
