// Port of test/parallel/test-http2-respond-file-filehandle.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: computed header keys [HTTP2_HEADER_X] are written as the constant's value (the same key).
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import * as fixtures from "../common/fixtures.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import http2 from "native:http2";
import assert from "native:assert";
import fs from "native:fs";

const {
  HTTP2_HEADER_CONTENT_TYPE,
  HTTP2_HEADER_CONTENT_LENGTH
} = http2.constants;

const fname = fixtures.path('elipses.txt');
const data = fs.readFileSync(fname);
const stat = fs.statSync(fname);
fs.promises.open(fname, 'r').then(common.mustCall((fileHandle) => {
  const server = http2.createServer();
  server.on('stream', (stream) => {
    stream.respondWithFD(fileHandle, {
      'content-type': 'text/plain',
      'content-length': stat.size,
    });
  });
  server.on('close', common.mustCall(() => fileHandle.close()));
  server.listen(0, common.mustCall(() => {

    const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
    const req = client.request();

    req.on('response', common.mustCall((headers) => {
      assert.strictEqual(headers['content-type'], 'text/plain');
      assert.strictEqual(+headers['content-length']!, data.length);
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
}));
