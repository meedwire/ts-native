// Port of test/parallel/test-http2-serve-file.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: computed header keys [HTTP2_HEADER_X] are written as the constant's value (the same key).
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import * as fixtures from "../common/fixtures.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import http2 from "native:http2";
import fs from "native:fs";
import tls from "native:tls";

const ajs_data = fixtures.readSync('a.js', 'utf8');

const {
  HTTP2_HEADER_PATH,
  HTTP2_HEADER_STATUS
} = http2.constants;

const key = fixtures.readKey('agent8-key.pem', 'binary');
const cert = fixtures.readKey('agent8-cert.pem', 'binary');
const ca = fixtures.readKey('fake-startcom-root-cert.pem', 'binary');

const server = http2.createSecureServer({ key, cert });

server.on('stream', (stream, headers) => {
  const name = headers[':path']!.slice(1);
  const file = fixtures.path(name);
  fs.stat(file, (err, stat) => {
    if (err != null || stat.isDirectory()) {
      stream.respond({ ':status': 404 });
      stream.end();
    } else {
      stream.respond({ ':status': 200 });
      const str = fs.createReadStream(file);
      str.pipe(stream);
    }
  });
});

server.listen(0, () => {

  const secureContext = tls.createSecureContext({ ca });
  const client = http2.connect(`https://localhost:${(server.address() as AddressInfo).port}`,
                               { secureContext });

  let remaining = 2;
  function maybeClose() {
    if (--remaining === 0) {
      client.close();
      server.close();
    }
  }

  // Request for a file that does exist, response is 200
  const req1 = client.request({ ':path': '/a.js' },
                              { endStream: true });
  req1.on('response', common.mustCall((headers) => {
    assert.strictEqual(headers[':status'], 200);
  }));
  let req1_data = '';
  req1.setEncoding('utf8');
  req1.on('data', (chunk: string) => req1_data += chunk);
  req1.on('end', common.mustCall(() => {
    assert.strictEqual(req1_data, ajs_data);
    maybeClose();
  }));

  // Request for a file that does not exist, response is 404
  const req2 = client.request({ ':path': '/does_not_exist' },
                              { endStream: true });
  req2.on('response', common.mustCall((headers) => {
    assert.strictEqual(headers[':status'], 404);
  }));
  req2.on('data', common.mustNotCall());
  req2.on('end', common.mustCall(() => maybeClose()));

});
