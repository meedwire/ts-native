// Port of test/parallel/test-https-client-checkServerIdentity.js (Node v22.22.2): requires are native:* imports and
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
// Adaptation: the options are typed (AgentOptions for the Agent, a RequestOptions copy for the request, same fields); checkServerIdentity returns undefined instead of false (both mean no error to Node, the d.ts type is Error | undefined); req.socket narrowed to TLSSocket with an instanceof guard.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import * as fixtures from "../common/fixtures.ts";
import https from "native:https";
import { TLSSocket } from "native:tls";
import type { PeerCertificate } from "native:tls";

const options = {
  key: fixtures.readKey('agent3-key.pem'),
  cert: fixtures.readKey('agent3-cert.pem')
};

const server = https.createServer(options, common.mustCall(function(req: IncomingMessage, res: ServerResponse) {
  res.writeHead(200);
  res.end();
  req.resume();
})).listen(0, function() {
  authorized();
});

function authorized() {
  const req = https.request({
    port: (server.address() as AddressInfo).port,
    rejectUnauthorized: true,
    ca: [fixtures.readKey('ca2-cert.pem')]
  }, common.mustNotCall());
  req.on('error', function(err) {
    override();
  });
  req.end();
}

function override() {
  const agentOptions: import("native:https").AgentOptions = {
    port: (server.address() as AddressInfo).port,
    rejectUnauthorized: true,
    ca: [fixtures.readKey('ca2-cert.pem')],
    checkServerIdentity: function(host: string, cert: PeerCertificate) {
      return undefined;
    }
  };
  const options: import("native:https").RequestOptions = { ...agentOptions };
  options.agent = new https.Agent(agentOptions);
  const req: import("native:http").ClientRequest = https.request(options, function(res: IncomingMessage) {
    assert(req.socket instanceof TLSSocket);
    assert(req.socket.authorized);
    server.close();
  });
  req.on('error', function(err) {
    throw err;
  });
  req.end();
}
