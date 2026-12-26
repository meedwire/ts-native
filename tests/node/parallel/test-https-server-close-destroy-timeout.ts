// Port of test/parallel/test-https-server-close-destroy-timeout.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: _http_server (kConnectionsCheckingInterval).
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import * as common from "../common/index.ts";
import assert from "native:assert";
if (!common.hasCrypto) {
  common.skip('missing crypto');
}

import { createServer } from "native:https";
const { kConnectionsCheckingInterval } = require('_http_server');

import * as fixtures from "../common/fixtures.ts";

const options = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem')
};

const server = createServer(options, function(req: IncomingMessage, res: ServerResponse) {});
server.listen(0, common.mustCall(function() {
  assert.strictEqual(server[kConnectionsCheckingInterval]._destroyed, false);
  server.close(common.mustCall(() => {
    assert(server[kConnectionsCheckingInterval]._destroyed);
  }));
}));
