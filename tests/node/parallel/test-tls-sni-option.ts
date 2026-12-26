// Port of test/parallel/test-tls-sni-option.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: `SNIContexts` is a typed `Record<string, SNIContext>` read with `common.getKey` (no dynamic key on a literal); `test(options)` gets an explicit options type (declares `port`); SNICallback `servername` is a string.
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
import { setTimeout } from "native:timers";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";
import * as fixtures from "../common/fixtures.ts";

function loadPEM(n: string) {
  return fixtures.readKey(`${n}.pem`);
}

const serverOptions = {
  key: loadPEM('agent2-key'),
  cert: loadPEM('agent2-cert'),
  requestCert: true,
  rejectUnauthorized: false,
  SNICallback: function(servername: string, callback: (arg0: null, arg1: {} | null) => void) {
    const context = common.getKey(SNIContexts, servername);

    // Just to test asynchronous callback
    setTimeout(function() {
      if (context) {
        if (context.emptyRegression)
          callback(null, {});
        else
          callback(null, tls.createSecureContext(context));
      } else {
        callback(null, null);
      }
    }, 100);
  }
};

interface SNIContext {
  key?: import("native:buffer").Buffer;
  cert?: import("native:buffer").Buffer;
  ca?: import("native:buffer").Buffer[];
  emptyRegression?: boolean;
}

const SNIContexts: Record<string, SNIContext> = {
  'a.example.com': {
    key: loadPEM('agent1-key'),
    cert: loadPEM('agent1-cert'),
    ca: [ loadPEM('ca2-cert') ]
  },
  'b.example.com': {
    key: loadPEM('agent3-key'),
    cert: loadPEM('agent3-cert')
  },
  'c.another.com': {
    emptyRegression: true
  }
};

test({
  port: undefined,
  key: loadPEM('agent1-key'),
  cert: loadPEM('agent1-cert'),
  ca: [loadPEM('ca1-cert')],
  servername: 'a.example.com',
  rejectUnauthorized: false
},
     true,
     { sni: 'a.example.com', authorized: false },
     null,
     null);

test({
  port: undefined,
  key: loadPEM('agent4-key'),
  cert: loadPEM('agent4-cert'),
  ca: [loadPEM('ca1-cert')],
  servername: 'a.example.com',
  rejectUnauthorized: false
},
     true,
     { sni: 'a.example.com', authorized: true },
     null,
     null);

test({
  port: undefined,
  key: loadPEM('agent2-key'),
  cert: loadPEM('agent2-cert'),
  ca: [loadPEM('ca2-cert')],
  servername: 'b.example.com',
  rejectUnauthorized: false
},
     true,
     { sni: 'b.example.com', authorized: false },
     null,
     null);

test({
  port: undefined,
  key: loadPEM('agent3-key'),
  cert: loadPEM('agent3-cert'),
  ca: [loadPEM('ca1-cert')],
  servername: 'c.wrong.com',
  rejectUnauthorized: false
},
     false,
     { sni: 'c.wrong.com', authorized: false },
     null,
     null);

test({
  port: undefined,
  key: loadPEM('agent3-key'),
  cert: loadPEM('agent3-cert'),
  ca: [loadPEM('ca1-cert')],
  servername: 'c.another.com',
  rejectUnauthorized: false
},
     false,
     null,
     'Client network socket disconnected before secure TLS ' +
       'connection was established',
     'Invalid SNI context');

function test(options: { port: number | undefined; key: import("native:buffer").Buffer; cert: import("native:buffer").Buffer; ca: import("native:buffer").Buffer[]; servername: string; rejectUnauthorized: boolean; }, clientResult: boolean, serverResult: { sni: string; authorized: boolean; } | null, clientError: null | string, serverError: null | string) {
  const server = tls.createServer(serverOptions, (c) => {
    assert.deepStrictEqual(
      serverResult,
      { sni: c.servername, authorized: c.authorized }
    );
  });

  if (serverResult) {
    assert(!serverError);
    server.on('tlsClientError', common.mustNotCall());
  } else {
    assert(serverError);
    server.on('tlsClientError', common.mustCall((err) => {
      assert.strictEqual(err.message, serverError);
    }));
  }

  server.listen(0, () => {
    options.port = (server.address() as AddressInfo).port;
    const client: import("native:tls").TLSSocket = tls.connect(options, () => {
      const result = client.authorizationError &&
        (client.authorizationError === 'ERR_TLS_CERT_ALTNAME_INVALID');
      assert.strictEqual(result, clientResult);
      client.end();
    });

    client.on('close', common.mustCall(() => server.close()));

    if (clientError)
      client.on('error', common.mustCall((err) => {
        assert.strictEqual(err.message, clientError);
      }));
    else
      client.on('error', common.mustNotCall());
  });
}
