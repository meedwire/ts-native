// Port of test/parallel/test-http-destroyed-socket-write2.js (Node v22.22.2): requires are native:* imports and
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
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

// Verify that ECONNRESET is raised when writing to a http request
// where the server has ended the socket.

import assert from "native:assert";
import http from "native:http";

const kResponseDestroyed = Symbol('kResponseDestroyed');

const server: import("native:http").Server = http.createServer(function(req: IncomingMessage, res: ServerResponse) {
  req.on('data', common.mustCall(function() {
    res.destroy();
    server.emit(kResponseDestroyed);
  }));
});

server.listen(0, function(this: import("native:http").Server) {
  const req = http.request({
    port: (this.address() as AddressInfo).port,
    path: '/',
    method: 'POST'
  });

  server.once(kResponseDestroyed, common.mustCall(function() {
    req.write('hello');
  }));

  req.on('error', common.mustCall(function(er) {
    assert.strictEqual(req.res, null);
    switch (er.code) {
      // This is the expected case
      case 'ECONNRESET':
        break;

      // On Windows, this sometimes manifests as ECONNABORTED
      case 'ECONNABORTED':
        break;

      // This test is timing sensitive so an EPIPE is not out of the question.
      // It should be infrequent, given the 50 ms timeout, but not impossible.
      case 'EPIPE':
        break;

      default:
        // Write to a torn down client should RESET or ABORT
        assert.fail(`Unexpected error code ${er.code}`);
    }


    assert.strictEqual(req.outputData.length, 0);
    server.close();
  }));

  req.on('response', common.mustNotCall());
  req.write('hello', common.mustSucceed());
});
