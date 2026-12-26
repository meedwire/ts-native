// Port of test/parallel/test-http2-multistream-destroy-on-read-tls.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import * as fixtures from "../common/fixtures.ts";
import http2 from "native:http2";

// Regression test for https://github.com/nodejs/node/issues/29353.
// Test that it’s okay for an HTTP2 + TLS server to destroy a stream instance
// while reading it.

const server = http2.createSecureServer({
  key: fixtures.readKey('agent2-key.pem'),
  cert: fixtures.readKey('agent2-cert.pem')
});

const filenames = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];

server.on('stream', common.mustCall((stream) => {
  function write() {
    stream.write('a'.repeat(10240));
    stream.once('drain', write);
  }
  write();
}, filenames.length));

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`https://localhost:${(server.address() as AddressInfo).port}`, {
    ca: fixtures.readKey('agent2-cert.pem'),
    servername: 'agent2'
  });

  let destroyed = 0;
  for (const entry of filenames) {
    const stream = client.request({
      ':path': `/${entry}`
    });
    stream.once('data', common.mustCall(() => {
      stream.destroy();

      if (++destroyed === filenames.length) {
        client.destroy();
        server.close();
      }
    }));
  }
}));
