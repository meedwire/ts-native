// Port of test/parallel/test-https-client-reject.js (Node v22.22.2): requires are native:* imports and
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
// Adaptation: req.socket is narrowed to TLSSocket with an instanceof guard (the https server socket always is one) so authorized/authorizationError type-check.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import * as fixtures from "../common/fixtures.ts";

import assert from "native:assert";
import https from "native:https";
import { TLSSocket } from "native:tls";

const options = {
  key: fixtures.readKey('rsa_private.pem'),
  cert: fixtures.readKey('rsa_cert.crt')
};

const server = https.createServer(options, common.mustCall(function(req: IncomingMessage, res: ServerResponse) {
  res.writeHead(200);
  res.end();
  req.resume();
}, 2)).listen(0, function() {
  unauthorized();
});

function unauthorized() {
  const req: import("native:http").ClientRequest = https.request({
    port: (server.address() as AddressInfo).port,
    rejectUnauthorized: false
  }, function(res: IncomingMessage) {
    assert(req.socket instanceof TLSSocket);
    assert(!req.socket.authorized);
    res.resume();
    rejectUnauthorized();
  });
  req.on('error', function(err) {
    throw err;
  });
  req.end();
}

function rejectUnauthorized() {
  const options: Record<string, number | import("native:https").Agent> = {
    port: (server.address() as AddressInfo).port
  };
  options.agent = new https.Agent(options);
  const req = https.request(options, common.mustNotCall());
  req.on('error', function(err) {
    authorized();
  });
  req.end();
}

function authorized() {
  const options: Record<string, number | import("native:buffer").Buffer[] | import("native:https").Agent> = {
    port: (server.address() as AddressInfo).port,
    ca: [fixtures.readKey('rsa_cert.crt')]
  };
  options.agent = new https.Agent(options);
  const req: import("native:http").ClientRequest = https.request(options, function(res: IncomingMessage) {
    res.resume();
    assert(req.socket instanceof TLSSocket);
    assert(req.socket.authorized);
    server.close();
  });
  req.on('error', common.mustNotCall());
  req.end();
}
