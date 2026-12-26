// Port of test/parallel/test-http2-compat-serverresponse-trailers.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: @ts-expect-error on the setTrailer call with an invalid numeric value.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";

const server = http2.createServer();
server.listen(0, common.mustCall(() => {
  const port = (server.address() as AddressInfo).port;
  server.once('request', common.mustCall((request, response) => {
    response.addTrailers({
      ABC: 123
    });
    // @ts-expect-error: a numeric trailer value is invalid on purpose (the assert.throws below checks the error)
    response.setTrailer('ABCD', 123);

    assert.throws(
      () => response.addTrailers({ '': 'test' }),
      {
        code: 'ERR_INVALID_HTTP_TOKEN',
        name: 'TypeError',
        message: 'Header name must be a valid HTTP token [""]'
      }
    );
    assert.throws(
      // @ts-expect-error: a missing or invalid trailer, on purpose (the call must throw)
      () => response.setTrailer('test', undefined),
      {
        code: 'ERR_HTTP2_INVALID_HEADER_VALUE',
        name: 'TypeError',
        message: 'Invalid value "undefined" for header "test"'
      }
    );
    assert.throws(
      // @ts-expect-error: a missing or invalid trailer, on purpose (the call must throw)
      () => response.setTrailer('test', null),
      {
        code: 'ERR_HTTP2_INVALID_HEADER_VALUE',
        name: 'TypeError',
        message: 'Invalid value "null" for header "test"'
      }
    );
    assert.throws(
      // @ts-expect-error: a missing or invalid trailer, on purpose (the call must throw)
      () => response.setTrailer(), // Trailer name undefined
      {
        code: 'ERR_INVALID_ARG_TYPE',
        name: 'TypeError',
        message: 'The "name" argument must be of type string. Received ' +
                 'undefined'
      }
    );
    assert.throws(
      // @ts-expect-error: a missing or invalid trailer, on purpose (the call must throw)
      () => response.setTrailer(''),
      {
        code: 'ERR_INVALID_HTTP_TOKEN',
        name: 'TypeError',
        message: 'Header name must be a valid HTTP token [""]'
      }
    );

    response.end('hello');
  }));

  const url = `http://localhost:${port}`;
  const client: http2.ClientHttp2Session = http2.connect(url, common.mustCall(() => {
    const request: http2.ClientHttp2Stream = client.request();
    request.on('trailers', common.mustCall((headers) => {
      assert.strictEqual(headers.abc, '123');
      assert.strictEqual(headers.abcd, '123');
    }));
    request.resume();
    request.on('end', common.mustCall(() => {
      client.close();
      server.close();
    }));
  }));
}));
