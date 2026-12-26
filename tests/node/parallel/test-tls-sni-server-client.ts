// Port of test/parallel/test-tls-sni-server-client.js (Node v22.22.2): requires are native:* imports and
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
  cert: loadPEM('agent2-cert')
};

const SNIContexts = {
  'a.example.com': {
    key: loadPEM('agent1-key'),
    cert: loadPEM('agent1-cert')
  },
  'asterisk.test.com': {
    key: loadPEM('agent3-key'),
    cert: loadPEM('agent3-cert')
  },
  'chain.example.com': {
    key: loadPEM('agent6-key'),
    // NOTE: Contains ca3 chain cert
    cert: loadPEM('agent6-cert')
  }
};

test(
  {
    ca: [loadPEM('ca1-cert')],
    servername: 'a.example.com'
  },
  true,
  'a.example.com'
);

test(
  {
    ca: [loadPEM('ca2-cert')],
    servername: 'b.test.com',
  },
  true,
  'b.test.com'
);

test(
  {
    ca: [loadPEM('ca2-cert')],
    servername: 'a.b.test.com',
  },
  false,
  'a.b.test.com'
);

test(
  {
    ca: [loadPEM('ca1-cert')],
    servername: 'c.wrong.com',
  },
  false,
  'c.wrong.com'
);

test(
  {
    ca: [loadPEM('ca1-cert')],
    servername: 'chain.example.com',
  },
  true,
  'chain.example.com'
);

function test(options: { ca: import("native:buffer").Buffer[]; servername: string; }, clientResult: boolean, serverResult: string) {
  const server = tls.createServer(serverOptions, (c: { servername: unknown; authorized: unknown; }) => {
    assert.strictEqual(c.servername, serverResult);
    assert.strictEqual(c.authorized, false);
  });

  server.addContext('a.example.com', SNIContexts['a.example.com']);
  server.addContext('*.test.com', SNIContexts['asterisk.test.com']);
  server.addContext('chain.example.com', SNIContexts['chain.example.com']);

  server.on('tlsClientError', common.mustNotCall());

  server.listen(0, () => {
    const client = tls.connect({
      ...options,
      port: (server.address() as AddressInfo).port,
      rejectUnauthorized: false
    }, () => {
      const result = client.authorizationError &&
        (client.authorizationError === 'ERR_TLS_CERT_ALTNAME_INVALID');
      assert.strictEqual(result, clientResult);
      client.end();
    });

    client.on('close', common.mustCall(() => {
      server.close();
    }));
  });
}
