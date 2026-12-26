// Port of test/parallel/test-http2-client-upload.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Verifies that uploading data from a client works
import { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";
import fs from "native:fs";
import * as fixtures from "../common/fixtures.ts";
import Countdown from "../common/countdown.ts";

const loc = fixtures.path('person-large.jpg');
let fileData: unknown;

assert(fs.existsSync(loc));

fs.readFile(loc, common.mustSucceed((data) => {
  fileData = data;

  const server = http2.createServer();
  let client: http2.ClientHttp2Session;

  const countdown = new Countdown(2, () => {
    server.close();
    client.close();
  });

  server.on('stream', common.mustCall((stream) => {
    let data = Buffer.alloc(0);
    stream.on('data', (chunk: Uint8Array<ArrayBufferLike>) => data = Buffer.concat([data, chunk]));
    stream.on('end', common.mustCall(() => {
      assert.deepStrictEqual(data, fileData);
    }));
    // Waiting on close avoids spurious ECONNRESET seen in windows CI.
    // Not sure if this is actually a bug; more details at
    // https://github.com/nodejs/node/issues/20750#issuecomment-511015247
    stream.on('close', () => countdown.dec());
    stream.respond();
    stream.end();
  }));

  server.listen(0, common.mustCall(() => {
    client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);

    const req = client.request({ ':method': 'POST' });
    req.on('response', common.mustCall());

    req.resume();
    req.on('end', common.mustCall());

    const str = fs.createReadStream(loc);
    str.on('end', common.mustCall());
    str.on('close', () => countdown.dec());
    str.pipe(req);
  }));
}));
