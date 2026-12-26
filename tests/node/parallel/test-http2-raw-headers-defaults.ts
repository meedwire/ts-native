// Port of test/parallel/test-http2-raw-headers-defaults.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";

{
  const server = http2.createServer();
  server.on('stream', common.mustCall((stream, _headers, _flags, rawHeaders) => {
    assert.deepStrictEqual(rawHeaders, [
      ':method', 'GET',
      ':authority', `localhost:${(server.address() as AddressInfo).port}`,
      ':scheme', 'http',
      ':path', '/',
      'a', 'b',
      'x-foo', 'bar', // Lowercased as required for HTTP/2
      'a', 'c', // Duplicate header order preserved
    ]);
    stream.respond([
      'x', '1',
      'x-FOO', 'bar',
      'x', '2',
    ]);

    assert.partialDeepStrictEqual(stream.sentHeaders, {
      '__proto__': null,
      ':status': 200,
      'x': [ '1', '2' ],
      'x-FOO': 'bar',
    });

    assert.strictEqual(typeof stream.sentHeaders.date, 'string');

    stream.end();
  }));


  server.listen(0, common.mustCall(() => {
    const port = (server.address() as AddressInfo).port;
    const client = http2.connect(`http://localhost:${port}`);

    const req = client.request([
      'a', 'b',
      'x-FOO', 'bar',
      'a', 'c',
    ]).end();

    assert.deepStrictEqual(req.sentHeaders, {
      '__proto__': null,
      ':path': '/',
      ':scheme': 'http',
      ':authority': `localhost:${(server.address() as AddressInfo).port}`,
      ':method': 'GET',
      'a': [ 'b', 'c' ],
      'x-FOO': 'bar',
    });

    req.on('response', common.mustCall((_headers, _flags, rawHeaders) => {
      assert.strictEqual(rawHeaders.length, 10);
      assert.deepStrictEqual(rawHeaders.slice(0, 8), [
        ':status', '200',
        'x', '1',
        'x-foo', 'bar', // Lowercased as required for HTTP/2
        'x', '2', // Duplicate header order preserved
      ]);

      assert.strictEqual(rawHeaders[8], 'date');
      assert.strictEqual(typeof rawHeaders[9], 'string');

      client.close();
      server.close();
    }));
  }));
}
