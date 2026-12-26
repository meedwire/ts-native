// Port of test/parallel/test-http2-respond-file-push.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: computed header keys [HTTP2_HEADER_X] are written as the constant's value (the same key).
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import * as fixtures from "../common/fixtures.ts";

import http2 from "native:http2";
import assert from "native:assert";
import fs from "native:fs";

const {
  HTTP2_HEADER_CONTENT_TYPE,
  HTTP2_HEADER_CONTENT_LENGTH,
  HTTP2_HEADER_LAST_MODIFIED
} = http2.constants;

const fname = fixtures.path('elipses.txt');
const data = fs.readFileSync(fname);
const stat = fs.statSync(fname);
const fd = fs.openSync(fname, 'r');

const server = http2.createServer();
server.on('stream', (stream) => {
  stream.respond({});
  stream.end();

  stream.pushStream({
    ':path': '/file.txt',
    ':method': 'GET'
  }, (err: unknown, stream) => {
    assert.ifError(err);
    stream.respondWithFD(fd, {
      'content-type': 'text/plain',
      'content-length': stat.size,
      'last-modified': stat.mtime.toUTCString()
    });
  });

  stream.end();
});

server.on('close', common.mustCall(() => fs.closeSync(fd)));

server.listen(0, () => {

  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);

  let expected = 2;
  function maybeClose() {
    if (--expected === 0) {
      server.close();
      client.close();
    }
  }

  const req = client.request({});

  req.on('response', common.mustCall());

  client.on('stream', common.mustCall((stream, headers) => {

    stream.on('push', common.mustCall((headers) => {
      assert.strictEqual(headers['content-type'], 'text/plain');
      assert.strictEqual(+headers['content-length']!, data.length);
      assert.strictEqual(headers['last-modified'],
                         stat.mtime.toUTCString());
    }));

    stream.setEncoding('utf8');
    let check = '';
    stream.on('data', (chunk: string) => check += chunk);
    stream.on('end', common.mustCall(() => {
      assert.strictEqual(check, data.toString('utf8'));
      maybeClose();
    }));

  }));

  req.resume();
  req.on('end', maybeClose);

  req.end();
});
