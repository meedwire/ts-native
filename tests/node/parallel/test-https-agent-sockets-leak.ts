// Port of test/parallel/test-https-agent-sockets-leak.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted: tls.Server(...)/https.Server(...)/https.Agent(...) without `new` take `new` (Node's constructors return `new` themselves).
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import https from "native:https";
import assert from "native:assert";
import * as fixtures from "../common/fixtures.ts";

const options = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem'),
  ca: fixtures.readKey('ca1-cert.pem')
};

const server = new https.Server(options, common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.writeHead(200);
  res.end('https\n');
}));

const agent = new https.Agent({
  keepAlive: false
});

server.listen(0, common.mustCall(() => {
  https.get({
    // Node reads server.address().host, a field AddressInfo does not have: the value is undefined.
    host: undefined,
    port: (server.address() as AddressInfo).port,
    headers: { host: 'agent1' },
    rejectUnauthorized: true,
    ca: options.ca,
    agent: agent
  }, common.mustCall((res: IncomingMessage) => {
    res.resume();
    server.close();

    // Only one entry should exist in agent.sockets pool
    // If there are more entries in agent.sockets,
    // removeSocket will not delete them resulting in a resource leak
    assert.strictEqual(Object.keys(agent.sockets).length, 1);

    res.req!.on('close', common.mustCall(() => {
      // To verify that no leaks occur, check that no entries
      // exist in agent.sockets pool after both request and socket
      // has been closed.
      assert.strictEqual(Object.keys(agent.sockets).length, 0);
    }));
  }));
}));
