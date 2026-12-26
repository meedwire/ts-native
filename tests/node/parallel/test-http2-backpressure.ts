// Port of test/parallel/test-http2-backpressure.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Verifies that a full HTTP2 pipeline handles backpressure.
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";
import { duplexPair } from "native:stream";

{
  let req: { _readableState: { highWaterMark: number; }; setEncoding: (arg0: string) => void; end: () => void; };
  const server = http2.createServer();
  server.on('stream', mustCallAsync(async (stream: { respond: (arg0: { 'content-type': string; ':status': number; }) => void; _writableState: { highWaterMark: number; }; write: (arg0: string) => unknown; }, headers) => {
    stream.respond({
      'content-type': 'text/html',
      ':status': 200
    });
    req._readableState.highWaterMark = 20;
    stream._writableState.highWaterMark = 20;
    assert.strictEqual(stream.write('A'.repeat(5)), true);
    assert.strictEqual(stream.write('A'.repeat(40)), false);
    assert.strictEqual(await event(req, 'data'), 'A'.repeat(5));
    assert.strictEqual(await event(req, 'data'), 'A'.repeat(40));
    await event(stream, 'drain');
    assert.strictEqual(stream.write('A'.repeat(5)), true);
    assert.strictEqual(stream.write('A'.repeat(40)), false);
  }));

  const [ clientSide, serverSide ] = duplexPair();
  server.emit('connection', serverSide);

  const client = http2.connect('http://localhost:80', {
    createConnection: common.mustCall(() => clientSide)
  });

  req = client.request({ ':path': '/' });
  req.setEncoding('utf8');
  req.end();
}

function event(ee, eventName: string) {
  return new Promise((resolve) => {
    ee.once(eventName, common.mustCall(resolve));
  });
}

function mustCallAsync(fn, exact: number | undefined) {
  return common.mustCall((...args) => {
    return Promise.resolve(fn(...args)).then(common.mustCall((val) => val));
  }, exact);
}
