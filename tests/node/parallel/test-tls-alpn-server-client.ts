// Port of test/parallel/test-tls-alpn-server-client.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: the results/options/callbacks are typed (AlpnResult, ConnectionOptions, TlsOptions) and read with !; the throws validator checks instanceof Error before reading code.
// Typed: the error is a system error (it has code).
// Typed: server.address() is an AddressInfo once listening.
import "native:string";
import * as __node____common_crypto from "../common/crypto.ts";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto) {
  common.skip('missing crypto');
}

import assert from "native:assert";
import { spawn } from "native:child_process";
import tls from "native:tls";
import * as fixtures from "../common/fixtures.ts";

function loadPEM(n: string) {
  return fixtures.readKey(`${n}.pem`);
}

const serverIP = common.localhostIPv4;

interface AlpnResult {
  server?: { ALPN: unknown };
  client?: { ALPN?: unknown; error?: import("native:net").ErrnoException };
}

function checkResults(result: AlpnResult, expected: { server: { ALPN: string | boolean; }; client: { ALPN: string | boolean; }; }) {
  assert.strictEqual(result.server!.ALPN, expected.server.ALPN);
  assert.strictEqual(result.client!.ALPN, expected.client.ALPN);
}

function runTest(clientsOptions: import("native:tls").ConnectionOptions[], serverOptions: import("native:tls").TlsOptions, cb: (results: AlpnResult[]) => void) {
  serverOptions.key = loadPEM('agent2-key');
  serverOptions.cert = loadPEM('agent2-cert');
  const results: AlpnResult[] = [];
  let clientIndex = 0;
  let serverIndex = 0;
  const server: import("native:tls").Server = tls.createServer(serverOptions, function(c) {
    results[serverIndex++]!.server = { ALPN: c.alpnProtocol };
  });

  server.listen(0, serverIP, function() {
    connectClient(clientsOptions);
  });

  function connectClient(options: import("native:tls").ConnectionOptions[]) {
    const opt = options.shift()!;
    opt.port = (server.address() as AddressInfo).port;
    opt.host = serverIP;
    opt.rejectUnauthorized = false;

    results[clientIndex] = {};

    function startNextClient() {
      if (options.length) {
        clientIndex++;
        connectClient(options);
      } else {
        server.close();
        server.on('close', () => {
          cb(results);
        });
      }
    }

    const client: import("native:tls").TLSSocket = tls.connect(opt, function() {
      results[clientIndex]!.client = { ALPN: client.alpnProtocol };
      client.end();
      startNextClient();
    }).on('error', function(err) {
      results[clientIndex]!.client = { error: err };
      startNextClient();
    });
  }

}

// Server: ALPN, Client: ALPN
function Test1() {
  const serverOptions = {
    ALPNProtocols: ['a', 'b', 'c'],
  };

  const clientsOptions = [{
    ALPNProtocols: ['a', 'b', 'c'],
  }, {
    ALPNProtocols: ['c', 'b', 'e'],
  }, {
    ALPNProtocols: ['x', 'y', 'c'],
  }];

  runTest(clientsOptions, serverOptions, function(results: AlpnResult[]) {
    // 'a' is selected by ALPN
    checkResults(results[0]!,
                 { server: { ALPN: 'a' },
                   client: { ALPN: 'a' } });
    // 'b' is selected by ALPN
    checkResults(results[1]!,
                 { server: { ALPN: 'b' },
                   client: { ALPN: 'b' } });
    // Nothing is selected by ALPN
    checkResults(results[2]!,
                 { server: { ALPN: 'c' },
                   client: { ALPN: 'c' } });
    // execute next test
    Test2();
  });
}

// Server: ALPN, Client: Nothing
function Test2() {
  const serverOptions = {
    ALPNProtocols: ['a', 'b', 'c'],
  };

  const clientsOptions = [{}, {}, {}];

  runTest(clientsOptions, serverOptions, function(results: AlpnResult[]) {
    // Nothing is selected by ALPN
    checkResults(results[0]!,
                 { server: { ALPN: false },
                   client: { ALPN: false } });
    // Nothing is selected by ALPN
    checkResults(results[1]!,
                 { server: { ALPN: false },
                   client: { ALPN: false } });
    // Nothing is selected by ALPN
    checkResults(results[2]!,
                 { server: { ALPN: false },
                   client: { ALPN: false } });
    // execute next test
    Test3();
  });
}

// Server: Nothing, Client: ALPN
function Test3() {
  const serverOptions = {};

  const clientsOptions = [{
    ALPNrotocols: ['a', 'b', 'c'],
  }, {
    ALPNProtocols: ['c', 'b', 'e'],
  }, {
    ALPNProtocols: ['first-priority-unsupported', 'x', 'y'],
  }];

  runTest(clientsOptions, serverOptions, function(results: AlpnResult[]) {
    // nothing is selected
    checkResults(results[0]!, { server: { ALPN: false },
                               client: { ALPN: false } });
    // nothing is selected
    checkResults(results[1]!, { server: { ALPN: false },
                               client: { ALPN: false } });
    // nothing is selected
    checkResults(results[2]!,
                 { server: { ALPN: false },
                   client: { ALPN: false } });
    // execute next test
    Test4();
  });
}

// Server: Nothing, Client: Nothing
function Test4() {
  const serverOptions = {};

  const clientsOptions = [{}, {}, {}];

  runTest(clientsOptions, serverOptions, function(results: AlpnResult[]) {
    // nothing is selected
    checkResults(results[0]!, { server: { ALPN: false },
                               client: { ALPN: false } });
    // nothing is selected
    checkResults(results[1]!, { server: { ALPN: false },
                               client: { ALPN: false } });
    // nothing is selected
    checkResults(results[2]!,
                 { server: { ALPN: false },
                   client: { ALPN: false } });
  });

  TestFatalAlert();
}

function TestFatalAlert() {
  const server = tls.createServer({
    ALPNProtocols: ['foo'],
    key: loadPEM('agent2-key'),
    cert: loadPEM('agent2-cert')
  }, common.mustNotCall());

  server.listen(0, serverIP, common.mustCall(() => {
    const { port } = server.address() as import("native:net").AddressInfo;

    // The Node.js client will just report ECONNRESET (older OpenSSL) or
    // ERR_SSL_TLSV1_ALERT_NO_APPLICATION_PROTOCOL because the connection
    // is severed before the TLS handshake completes.
    tls.connect({
      host: serverIP,
      port,
      rejectUnauthorized: false,
      ALPNProtocols: ['bar']
    }, common.mustNotCall()).on('error', common.mustCall((err) => {
      const allowedErrors = ['ECONNRESET', 'ERR_SSL_TLSV1_ALERT_NO_APPLICATION_PROTOCOL'];
      assert.ok(allowedErrors.includes(err.code!), `'${err.code}' was not one of ${allowedErrors}.`);

      // OpenSSL's s_client should output the TLS alert number, which is 120
      // for the 'no_application_protocol' alert.
      const { opensslCli } = __node____common_crypto;
      if (opensslCli) {
        const addr = `${serverIP}:${port}`;
        let stderr = '';
        spawn(opensslCli, ['s_client', '--alpn', 'bar', addr], {
          stdio: ['ignore', 'ignore', 'pipe']
        }).stderr!
          .setEncoding('utf8')
          .on('data', (chunk: string) => stderr += chunk)
          .on('close', common.mustCall(() => {
            assert.match(stderr, /SSL alert number 120/);
            server.close();
            TestALPNCallback();
          }));
      } else {
        server.close();
        TestALPNCallback();
      }
    }));
  }));
}

function TestALPNCallback() {
  // Server always selects the client's 2nd preference:
  const serverOptions: import("native:tls").TlsOptions = {
    ALPNCallback: common.mustCall(({ protocols }: { servername: string; protocols: string[] }) => {
      return protocols[1];
    }, 2)
  };

  const clientsOptions = [{
    ALPNProtocols: ['a', 'b', 'c'],
  }, {
    ALPNProtocols: ['a'],
  }];

  runTest(clientsOptions, serverOptions, function(results) {
    // Callback picks 2nd preference => picks 'b'
    checkResults(results[0]!,
                 { server: { ALPN: 'b' },
                   client: { ALPN: 'b' } });

    // Callback picks 2nd preference => undefined => ALPN rejected:
    assert.strictEqual(results[1]!.server, undefined);
    const allowedErrors = ['ECONNRESET', 'ERR_SSL_TLSV1_ALERT_NO_APPLICATION_PROTOCOL'];
    assert.ok(allowedErrors.includes(results[1]!.client!.error!.code!), `'${results[1]!.client!.error!.code!}' was not one of ${allowedErrors}.`);

    TestBadALPNCallback();
  });
}

function TestBadALPNCallback() {
  // Server always returns a fixed invalid value:
  const serverOptions = {
    key: loadPEM('agent2-key'),
    cert: loadPEM('agent2-cert'),
    ALPNCallback: common.mustCall(() => 'http/5')
  };

  const server = tls.createServer(serverOptions);

  // Error should be emitted via tlsClientError, not as uncaughtException
  server.on('tlsClientError', common.mustCall((error, socket) => {
    assert.strictEqual((error as import("native:net").ErrnoException).code, 'ERR_TLS_ALPN_CALLBACK_INVALID_RESULT');
    socket.destroy();
  }));

  server.listen(0, serverIP, common.mustCall(() => {
    const client = tls.connect({
      port: (server.address() as AddressInfo).port,
      host: serverIP,
      rejectUnauthorized: false,
      ALPNProtocols: ['http/1', 'h2'],
    }, common.mustNotCall());

    client.on('error', common.mustCall((err) => {
      // Client gets reset when server handles error via tlsClientError
      const allowedErrors = ['ECONNRESET', 'ERR_SSL_TLSV1_ALERT_NO_APPLICATION_PROTOCOL'];
      assert.ok(allowedErrors.includes(err.code!), `'${err.code}' was not one of ${allowedErrors}.`);
      server.close();
      TestALPNOptionsCallback();
    }));
  }));
}

function TestALPNOptionsCallback() {
  // Server sets two incompatible ALPN options:
  assert.throws(() => tls.createServer({
    ALPNCallback: () => 'a',
    ALPNProtocols: ['b', 'c']
  }), (error: unknown) => error instanceof Error && (error as import("native:net").ErrnoException).code === 'ERR_TLS_ALPN_CALLBACK_WITH_PROTOCOLS');
}

Test1();
