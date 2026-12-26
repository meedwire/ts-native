// Port of test/parallel/test-https-client-override-global-agent.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted: tls.Server(...)/https.Server(...)/https.Agent(...) without `new` take `new` (Node's constructors return `new` themselves).
import process from "native:process";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import * as fixtures from "../common/fixtures.ts";
import assert from "native:assert";
import https from "native:https";

// Disable strict server certificate validation by the client
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const options = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem')
};

const server = new https.Server(options, common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.writeHead(200);
  res.end('Hello, World!');
}));

server.listen(0, common.mustCall(() => {
  const agent = new https.Agent();
  const name = agent.getName({ port: (server.address() as AddressInfo).port });
  https.globalAgent = agent;

  makeRequest();
  assert(name in agent.sockets); // Agent has indeed been used
}));

function makeRequest() {
  const req = https.get({
    port: (server.address() as AddressInfo).port
  });
  req.on('close', () =>
    server.close());
}
