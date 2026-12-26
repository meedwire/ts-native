// Port of test/parallel/test-http2-trailers.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: a listener's this is its emitter (Node calls it so).
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import h2, { type IncomingHttpHeaders, type ServerHttp2Stream } from "native:http2";
const body =
  '<html><head></head><body><h1>this is some data</h2></body></html>';
const trailerKey = 'test-trailer';
const trailerValue = 'testing';
// `headers[trailerKey]` reads through common.getKey and `{ [trailerKey]: trailerValue }` names the key itself
// (computed and dynamic keys are outside TS Native Strong).

const server = h2.createServer();

// We use the lower-level API here
server.on('stream', common.mustCall(onStream));

function onStream(stream: ServerHttp2Stream, headers: IncomingHttpHeaders, flags: number) {
  stream.on('trailers', common.mustCall((headers) => {
    assert.strictEqual(common.getKey(headers, trailerKey), trailerValue);
    stream.end(body);
  }));
  stream.respond({
    'content-type': 'text/html',
    ':status': 200
  }, { waitForTrailers: true });
  stream.on('wantTrailers', () => {
    stream.sendTrailers({ 'test-trailer': trailerValue });
    assert.throws(
      () => stream.sendTrailers({}),
      {
        code: 'ERR_HTTP2_TRAILERS_ALREADY_SENT',
        name: 'Error'
      }
    );
  });

  assert.throws(
    () => stream.sendTrailers({}),
    {
      code: 'ERR_HTTP2_TRAILERS_NOT_READY',
      name: 'Error'
    }
  );
}

server.listen(0);

server.on('listening', common.mustCall(function(this: import("native:http2").Http2Server) {
  const client = h2.connect(`http://localhost:${(this.address() as AddressInfo).port}`);
  const req = client.request({ ':path': '/', ':method': 'POST' },
                             { waitForTrailers: true });
  req.on('wantTrailers', () => {
    req.sendTrailers({ 'test-trailer': trailerValue });
  });
  req.on('data', common.mustCall());
  req.on('trailers', common.mustCall((headers) => {
    assert.strictEqual(common.getKey(headers, trailerKey), trailerValue);
  }));
  req.on('close', common.mustCall(() => {
    assert.throws(
      () => req.sendTrailers({}),
      {
        code: 'ERR_HTTP2_INVALID_STREAM',
        name: 'Error'
      }
    );
    server.close();
    client.close();
  }));
  req.end('data');

}));
