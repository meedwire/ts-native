// Port of test/parallel/test-https-server-connections-checking-leak.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Flags: --expose-gc
// Check that creating a server without listening does not leak resources.
import { setImmediate } from "native:timers";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import * as common from "../common/index.ts";

if (!common.hasCrypto) {
  common.skip('missing crypto');
}

import { onGC } from "../common/gc.ts";
import Countdown from "../common/countdown.ts";

import https from "native:https";
const max = 100;

// Note that Countdown internally calls common.mustCall, that's why it's not done here.
const countdown = new Countdown(max, () => {});

for (let i = 0; i < max; i++) {
  const server = https.createServer((req: IncomingMessage, res: ServerResponse) => {});
  onGC(server, { ongc: countdown.dec.bind(countdown) });
}

setImmediate(() => {
  globalThis.gc();
});
