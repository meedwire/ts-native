// Port of test/parallel/test-http2-cancel-while-client-reading.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import * as fixtures from "../common/fixtures.ts";
if (!common.hasCrypto) {
  common.skip('missing crypto');
}

import http2 from "native:http2";
const key = fixtures.readKey('agent1-key.pem', 'binary');
const cert = fixtures.readKey('agent1-cert.pem', 'binary');

const server = http2.createSecureServer({ key, cert });

let client_stream: http2.ClientHttp2Stream;

server.on('stream', common.mustCall(function(stream) {
  stream.resume();
  stream.on('data', function(chunk) {
    stream.write(chunk);
    client_stream.pause();
    client_stream.close(http2.constants.NGHTTP2_CANCEL);
  });
  stream.on('error', () => {});
}));

server.listen(0, function() {
  const client = http2.connect(`https://localhost:${(server.address() as AddressInfo).port}`,
                               { rejectUnauthorized: false }
  );
  client_stream = client.request({ ':method': 'POST' });
  client_stream.on('close', common.mustCall(() => {
    client.close();
    server.close();
  }));
  client_stream.resume();
  client_stream.write(Buffer.alloc(1024 * 1024));
});
