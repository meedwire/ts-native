// Port of test/parallel/test-http2-respond-file.js (Node v22.22.2): requires are native:* imports and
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

const server = http2.createServer();
server.on('stream', common.mustCall((stream) => {
  stream.respondWithFile(fname, {
    'content-type': 'text/plain'
  }, {
    statCheck(stat, headers) {
      headers['last-modified'] = stat.mtime.toUTCString();
      headers['content-length'] = stat.size;
    }
  });
}));

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  const req = client.request();

  req.on('response', common.mustCall((headers) => {
    assert.strictEqual(headers['content-type'], 'text/plain');
    assert.strictEqual(+headers['content-length']!, data.length);
    assert.strictEqual(headers['last-modified'],
                       stat.mtime.toUTCString());
  }));
  req.setEncoding('utf8');
  let check = '';
  req.on('data', (chunk: string) => check += chunk);
  req.on('end', common.mustCall(() => {
    assert.strictEqual(check, data.toString('utf8'));
    client.close();
    server.close();
  }));
  req.end();
}));
