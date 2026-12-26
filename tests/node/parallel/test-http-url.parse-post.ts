// Port of test/parallel/test-http-url.parse-post.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: a property the test adds to an object goes through Object.assign (the same object, the same write).
// Copyright Joyent, Inc. and other Node contributors.
//
// Permission is hereby granted, free of charge, to any person obtaining a
// copy of this software and associated documentation files (the
// "Software"), to deal in the Software without restriction, including
// without limitation the rights to use, copy, modify, merge, publish,
// distribute, sublicense, and/or sell copies of the Software, and to permit
// persons to whom the Software is furnished to do so, subject to the
// following conditions:
//
// The above copyright notice and this permission notice shall be included
// in all copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
// OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
// MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN
// NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
// DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
// OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE
// USE OR OTHER DEALINGS IN THE SOFTWARE.
import "native:string";
import type { AddressInfo } from "native:net";
import "../common/index.ts";
import assert from "native:assert";
import http, { IncomingMessage } from "native:http";
import url from "native:url";

let testURL: import("native:url").Url | undefined;

function check(request: IncomingMessage) {
  // url.parse should not mess with the method
  assert.strictEqual(request.method, 'POST');
  // Everything else should be right
  assert.strictEqual(request.url, '/asdf?qwer=zxcv');
  // The host header should use the url.parse.hostname
  assert.strictEqual(request.headers.host,
                     `${testURL!.hostname}:${testURL!.port}`);
}

const server: import("native:http").Server = http.createServer(function(request, response) {
  // Run the check function
  check(request);
  response.writeHead(200, {});
  response.end('ok');
  server.close();
});

server.listen(0, function(this: import("native:http").Server) {
  testURL = url.parse(`http://localhost:${(this.address() as AddressInfo).port}/asdf?qwer=zxcv`);
  Object.assign(testURL, { method: 'POST' });

  // make the request
  http.request(testURL).end();
});
