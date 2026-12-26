// Port of test/parallel/test-http2-compat-serverresponse.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import h2 from "native:http2";

// Http2ServerResponse should expose convenience properties

const server = h2.createServer();
server.listen(0, common.mustCall(function() {
  const port = (server.address() as AddressInfo).port;
  server.once('request', common.mustCall(function(request, response) {
    assert.strictEqual(response.req, request);

    // Verify that writing to response.req is allowed.
    response.req = null;

    response.on('finish', common.mustCall(function() {
      process.nextTick(() => {
        server.close();
      });
    }));
    response.end();
  }));

  const url = `http://localhost:${port}`;
  const client: h2.ClientHttp2Session = h2.connect(url, common.mustCall(function() {
    const headers = {
      ':path': '/foobar',
      ':method': 'GET',
      ':scheme': 'http',
      ':authority': `localhost:${port}`
    };
    const request: h2.ClientHttp2Stream = client.request(headers);
    request.on('end', common.mustCall(function() {
      client.close();
    }));
    request.end();
    request.resume();
  }));
}));
