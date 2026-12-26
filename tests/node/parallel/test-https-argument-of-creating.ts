// Port of test/parallel/test-https-argument-of-creating.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import { mustNotMutateObjectDeep } from "../common/must-not-mutate.ts";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import https from "native:https";
import { Buffer } from "native:buffer";
import tls from "native:tls";

// Adaptation: typed holder for tls.convertALPNProtocols' output (Strong: no property access on `{}`).
const dftProtocol: { ALPNProtocols: Buffer } = { ALPNProtocols: Buffer.alloc(0) };

// Test for immutable `opts`
{
  const opts = mustNotMutateObjectDeep({
    foo: 'bar',
    ALPNProtocols: [ 'http/1.1' ],
  });
  const server = https.createServer(opts);

  tls.convertALPNProtocols([ 'http/1.1' ], dftProtocol);
  assert.strictEqual(server.ALPNProtocols?.compare(dftProtocol.ALPNProtocols),
                     0);
}


// Validate that `createServer` can work with the only argument requestListener
{
  const mustNotCall = common.mustNotCall();
  const server = https.createServer(mustNotCall);

  tls.convertALPNProtocols([ 'http/1.1' ], dftProtocol);
  assert.strictEqual(server.ALPNProtocols?.compare(dftProtocol.ALPNProtocols),
                     0);
  assert.strictEqual(server.listeners('request').length, 1);
  assert.strictEqual(server.listeners('request')[0], mustNotCall);
}


// Validate that `createServer` can work with no arguments
{
  const server = https.createServer();

  assert.strictEqual(server.ALPNProtocols?.compare(dftProtocol.ALPNProtocols),
                     0);
  assert.strictEqual(server.listeners('request').length, 0);
}


// Validate that `createServer` only uses defaults when appropriate
{
  // Adaptation: ALPNCallback returns string | undefined (the declared contract), not void.
  const ALPNCallback = (): undefined => undefined;
  const server = https.createServer({
    ALPNCallback,
  });
  assert.strictEqual(server.ALPNProtocols, undefined);
  assert.strictEqual(server.ALPNCallback, ALPNCallback);
}
