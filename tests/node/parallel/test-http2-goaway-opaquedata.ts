// Port of test/parallel/test-http2-goaway-opaquedata.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: session is the stream's http2 session (a structural type would read its getters wrong in ntsc).
import { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";

const server = http2.createServer();
const data = Buffer.from([0x1, 0x2, 0x3, 0x4, 0x5]);
let session: import("native:http2").Http2Session;

server.on('stream', common.mustCall((stream) => {
  session = stream.session!;
  session.on('close', common.mustCall());
  session.goaway(0, 0, data);
  stream.respond();
  stream.end();
}));
server.on('close', common.mustCall());

server.listen(0, () => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  client.once('goaway', common.mustCall((code, lastStreamID, buf) => {
    assert.strictEqual(code, 0);
    assert.strictEqual(lastStreamID, 1);
    assert.deepStrictEqual(data, buf);
    session.close();
    server.close();
  }));
  const req = client.request();
  req.resume();
  req.on('end', common.mustCall());
  req.on('close', common.mustCall());
  req.end();
});
