// Port of test/parallel/test-http2-cookies.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import h2 from "native:http2";

const server = h2.createServer();

const setCookie = [
  'a=b',
  'c=d; Wed, 21 Oct 2015 07:28:00 GMT; Secure; HttpOnly',
  'e=f',
];

// We use the lower-level API here
server.on('stream', common.mustCall(onStream));

function onStream(stream: { respond: (arg0: { 'content-type': string; ':status': number; 'set-cookie': string[]; }) => void; end: (arg0: string) => void; }, headers: { abc: unknown; cookie: unknown; }, flags: undefined) {

  assert.strictEqual(typeof headers.abc, 'string');
  assert.strictEqual(headers.abc, '1, 2, 3');
  assert.strictEqual(typeof headers.cookie, 'string');
  assert.strictEqual(headers.cookie, 'a=b; c=d; e=f');

  stream.respond({
    'content-type': 'text/html',
    ':status': 200,
    'set-cookie': setCookie
  });

  stream.end('hello world');
}

server.listen(0);

server.on('listening', common.mustCall(() => {

  const client = h2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);

  const req = client.request({
    ':path': '/',
    'abc': [1, 2, 3],
    'cookie': ['a=b', 'c=d', 'e=f'],
  });
  req.resume();

  req.on('response', common.mustCall((headers) => {
    assert(Array.isArray(headers['set-cookie']));
    assert.deepStrictEqual(headers['set-cookie'], setCookie);
  }));

  req.on('end', common.mustCall(() => {
    server.close();
    client.close();
  }));
  req.end();

}));
