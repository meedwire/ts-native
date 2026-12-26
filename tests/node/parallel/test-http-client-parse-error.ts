// Port of test/parallel/test-http-client-parse-error.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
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
import * as common from "../common/index.ts";
import http from "native:http";
import net from "native:net";
import assert from "native:assert";
import Countdown from "../common/countdown.ts";

const countdown = new Countdown(2, () => server.close());

const payloads = [
  'HTTP/1.1 302 Object Moved\r\nContent-Length: 0\r\n\r\nhi world',
  'bad http = should trigger parse error',
];

// Create a TCP server
const server =
  net.createServer(common.mustCall((c: import("native:net").Socket) => c.end(payloads.shift()!), 2));

server.listen(0, common.mustCall(() => {
  for (let i = 0; i < 2; i++) {
    const req: import("native:http").ClientRequest = http.get({
      port: (server.address() as AddressInfo).port,
      path: '/'
    }).on('error', common.mustCall((e) => {
      assert.strictEqual(req.socket!.listenerCount('data'), 0);
      assert.strictEqual(req.socket!.listenerCount('end'), 1);
      common.expectsError({
        code: 'HPE_INVALID_CONSTANT',
        message: 'Parse Error: Expected HTTP/, RTSP/ or ICE/'
      })(e);
      countdown.dec();
    }));
  }
}));
