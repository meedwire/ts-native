// Port of test/parallel/test-tls-external-accessor.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";

// Ensure accessing ._external doesn't hit an assert in the accessor method.
{
  const pctx = tls.createSecureContext().context;
  const cctx = { __proto__: pctx };
  assert.throws(() => cctx._external, TypeError);
  pctx._external; // eslint-disable-line no-unused-expressions
}
{
  const pctx = tls.createSecurePair().credentials.context;
  const cctx = { __proto__: pctx };
  assert.throws(() => cctx._external, TypeError);
  pctx._external; // eslint-disable-line no-unused-expressions
}
