// Port of test/parallel/test-http2-session-graceful-close.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import h2 from "native:http2";

const server = h2.createServer();
let session: h2.ServerHttp2Session;

server.on('session', common.mustCall(function(s) {
  session = s;
  session.on('close', common.mustCall(function() {
    server.close();
  }));
}));

server.listen(0, common.mustCall(function() {
  const port = (server.address() as AddressInfo).port;

  const url = `http://localhost:${port}`;
  const client: h2.ClientHttp2Session = h2.connect(url, common.mustCall(function() {
    const headers = {
      ':path': '/',
      ':method': 'GET',
      ':scheme': 'http',
      ':authority': `localhost:${port}`
    };
    const request: h2.ClientHttp2Stream = client.request(headers);
    request.on('response', common.mustCall(function(headers) {
      assert.strictEqual(headers[':status'], 200);
    }, 1));
    request.on('end', common.mustCall(function() {
      client.close();
    }));
    request.end();
    request.resume();
  }));
  client.on('goaway', common.mustCallAtLeast(1));
}));

server.once('request', common.mustCall(function(request, response) {
  response.on('finish', common.mustCall(function() {
    session.close();
  }));
  response.end();
}));
