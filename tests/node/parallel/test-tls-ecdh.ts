// Port of test/parallel/test-tls-ecdh.js (Node v22.22.2): requires are native:* imports and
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
import __node_child_process from "native:child_process";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import * as fixtures from "../common/fixtures.ts";

if (!common.hasCrypto) {
  common.skip('missing crypto');
}

import { opensslCli } from "../common/crypto.ts";

if (!opensslCli) {
  common.skip('missing openssl-cli');
}

import assert from "native:assert";
import tls from "native:tls";

const exec = __node_child_process.exec;

const options = {
  key: fixtures.readKey('agent2-key.pem'),
  cert: fixtures.readKey('agent2-cert.pem'),
  ciphers: '-ALL:ECDHE-RSA-AES128-SHA256',
  ecdhCurve: 'prime256v1',
  maxVersion: 'TLSv1.2'
};

const reply = 'I AM THE WALRUS'; // Something recognizable

const server = tls.createServer(options, common.mustCall(function(conn: Socket) {
  conn.end(reply);
}));

server.listen(0, '127.0.0.1', common.mustCall(function(this: import("native:net").Server) {
  const cmd = common.escapePOSIXShell`"${opensslCli}" s_client -cipher ${
    options.ciphers} -connect 127.0.0.1:${(this.address() as AddressInfo).port}`;

  exec(...cmd, common.mustSucceed((stdout, stderr) => {
    assert(stdout.includes(reply));
    server.close();
  }));
}));
