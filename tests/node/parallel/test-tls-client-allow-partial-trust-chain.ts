// Port of test/parallel/test-tls-client-allow-partial-trust-chain.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import __node_tls from "native:tls";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto) { common.skip('missing crypto'); };

import assert from "native:assert";
import { once } from "native:events";
import * as fixtures from "../common/fixtures.ts";

// agent6-cert.pem is signed by intermediate cert of ca3.
// The server has a cert chain of agent6->ca3->ca1(root).

import { it, beforeEach, afterEach, describe } from "native:test";
import type { Buffer } from 'native:buffer';

describe('allowPartialTrustChain', { skip: !common.hasCrypto }, function() {
  const tls = __node_tls;
  let server;
  let client;
  let opts: { port: number; ca: Buffer; checkServerIdentity(): void; };

  beforeEach(async function() {
    server = tls.createServer({
      ca: fixtures.readKey('ca3-cert.pem'),
      key: fixtures.readKey('agent6-key.pem'),
      cert: fixtures.readKey('agent6-cert.pem'),
    }, (socket: Socket) => socket.resume());
    server.listen(0);
    await once(server, 'listening');

    opts = {
      port: (server.address() as AddressInfo).port,
      ca: fixtures.readKey('ca3-cert.pem'),
      checkServerIdentity() {}
    };
  });

  afterEach(async function() {
    client?.destroy();
    server?.close();
  });

  it('can connect successfully with allowPartialTrustChain: true', async function() {
    client = tls.connect({ ...opts, allowPartialTrustChain: true });
    await once(client, 'secureConnect'); // Should not throw
  });

  it('fails without with allowPartialTrustChain: true for an intermediate cert in the CA', async function() {
    // Consistency check: Connecting fails without allowPartialTrustChain: true
    await assert.rejects(async () => {
      const client = tls.connect(opts);
      await once(client, 'secureConnect');
    }, { code: 'UNABLE_TO_GET_ISSUER_CERT' });
  });
});
