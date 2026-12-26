// Port of test/parallel/test-http2-methods.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import h2, { type IncomingHttpHeaders, type ServerHttp2Stream } from "native:http2";

const server = h2.createServer();

const methods = ['GET', 'POST', 'PATCH', 'FOO', 'A_B_C'];
let expected = methods.length;

// We use the lower-level API here
server.on('stream', common.mustCall(onStream, expected));

function onStream(stream: ServerHttp2Stream, headers: IncomingHttpHeaders, flags: number) {
  const method = headers[':method']!;
  assert.notStrictEqual(method, undefined);
  assert(methods.includes(method), `method ${method} not included`);
  stream.respond({
    'content-type': 'text/html',
    ':status': 200
  });
  stream.end('hello world');
}

server.listen(0);

server.on('listening', common.mustCall(() => {

  const client = h2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);

  const headers: { ':path': string; ':method'?: string } = { ':path': '/' };

  methods.forEach((method) => {
    headers[':method'] = method;
    const req = client.request(headers);
    req.on('response', common.mustCall());
    req.resume();
    req.on('end', common.mustCall(() => {
      if (--expected === 0) {
        server.close();
        client.close();
      }
    }));
    req.end();
  });
}));
