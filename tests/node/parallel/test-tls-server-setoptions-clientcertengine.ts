// Port of test/parallel/test-tls-server-setoptions-clientcertengine.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";

{
  const server = tls.createServer();
  assert.strictEqual(server.clientCertEngine, undefined);
  common.expectWarning('DeprecationWarning',
                       'Server.prototype.setOptions() is deprecated',
                       'DEP0122');
  server.setOptions({ clientCertEngine: 'Cannonmouth' });
  assert.strictEqual(server.clientCertEngine, 'Cannonmouth');
}
