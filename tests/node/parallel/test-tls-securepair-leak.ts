// Port of test/parallel/test-tls-securepair-leak.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Flags: --expose-gc --no-deprecation
import process from "native:process";
import { setImmediate } from "native:timers";
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import { createSecureContext } from "native:tls";
import { createSecurePair } from "native:tls";

const before = process.memoryUsage().external;
{
  const context = createSecureContext();
  const options = {};
  for (let i = 0; i < 1e4; i += 1)
    createSecurePair(context, false, false, false, options).destroy();
}
setImmediate(() => {
  globalThis.gc();
  const after = process.memoryUsage().external;

  // It's not an exact science but a SecurePair grows .external by about 45 KiB.
  // Unless AdjustAmountOfExternalAllocatedMemory() is called on destruction,
  // 10,000 instances make it grow by well over 400 MiB.  Allow for some slop
  // because objects like buffers also affect the external limit.
  assert(after - before < 25 << 20);
});
