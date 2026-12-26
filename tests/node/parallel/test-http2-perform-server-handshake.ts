// Port of test/parallel/test-http2-perform-server-handshake.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import http2 from "native:http2";
import stream from "native:stream";
import { duplexPair } from "native:stream";

// Basic test
{
  const [ clientSide, serverSide ] = duplexPair();

  const client = http2.connect('http://example.com', {
    createConnection: () => clientSide,
  });

  const session = http2.performServerHandshake(serverSide);

  session.on('stream', common.mustCall((stream, headers) => {
    assert.strictEqual(headers[':path'], '/test');
    stream.respond({
      ':status': 200,
    });
    stream.end('hi!');
  }));

  const req = client.request({ ':path': '/test' });
  req.on('response', common.mustCall());
  req.end();
}

// Double bind should fail
{
  const socket = new stream.Duplex({
    read() {},
    write() {},
  });

  http2.performServerHandshake(socket);

  assert.throws(() => {
    http2.performServerHandshake(socket);
  }, { code: 'ERR_HTTP2_SOCKET_BOUND' });
}
