// Port of test/parallel/test-tls-env-extra-ca-with-options.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";
import { fork } from "native:child_process";
import * as fixtures from "../common/fixtures.ts";

const tests = [
  {
    get clientOptions() {
      const secureContext = tls.createSecureContext();
      secureContext.context.addCACert(
        fixtures.readKey('ca1-cert.pem')
      );

      return {
        secureContext
      };
    }
  },
  {
    clientOptions: {
      crl: fixtures.readKey('ca2-crl.pem')
    }
  },
  {
    clientOptions: {
      pfx: fixtures.readKey('agent1.pfx'),
      passphrase: 'sample'
    }
  },
];

if (process.argv[2]) {
  const testNumber = parseInt(process.argv[2], 10);
  assert(testNumber >= 0 && testNumber < tests.length);

  const test = tests[testNumber];

  const clientOptions = {
    ...test.clientOptions,
    port: process.argv[3],
    checkServerIdentity: common.mustCall()
  };

  const client: import("native:tls").TLSSocket = tls.connect(clientOptions, common.mustCall(() => {
    client.end('hi');
  }));
} else {
  const serverOptions = {
    key: fixtures.readKey('agent3-key.pem'),
    cert: fixtures.readKey('agent3-cert.pem')
  };

  for (const testNumber in tests) {
    const server: import("native:tls").Server = tls.createServer(serverOptions, common.mustCall((socket: Socket) => {
      socket.end('bye');
      server.close();
    }));

    server.listen(0, common.mustCall(() => {
      const env = {
        ...process.env,
        NODE_EXTRA_CA_CERTS: fixtures.path('keys', 'ca2-cert.pem')
      };

      const args = [
        testNumber,
        (server.address() as AddressInfo).port,
      ];

      fork(process.argv[1], args, { env }).on('exit', common.mustCall((status) => {
        assert.strictEqual(status, 0);
      }));
    }));
  }
}
