// Port of test/parallel/test-tls-econnreset.js (Node v22.22.2): requires are native:* imports and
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
import process from "native:process";
import "native:string";
import type { AddressInfo, ErrnoException } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import * as fixtures from "../common/fixtures.ts";
import net from "native:net";
import tls from "native:tls";

let clientError: ErrnoException | null = null;

const server: import("native:tls").Server = tls.createServer({
  cert: fixtures.readKey('agent1-cert.pem'),
  key: fixtures.readKey('agent1-key.pem'),
}, common.mustNotCall()).on('tlsClientError', function(err, conn) {
  assert(!clientError && conn);
  clientError = err;
  server.close();
}).listen(0, function(this: import("native:net").Server) {
  net.connect((this.address() as AddressInfo).port, function(this: import("native:net").Socket) {
    // Destroy the socket once it is connected, so the server sees ECONNRESET.
    this.destroy();
  }).on('error', common.mustNotCall());
});

process.on('exit', function() {
  assert(clientError);
  assert.match(clientError.message, /socket hang up/);
  assert.match(clientError.code!, /ECONNRESET/);
});
