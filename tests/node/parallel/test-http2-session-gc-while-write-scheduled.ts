// Port of test/parallel/test-http2-session-gc-while-write-scheduled.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Flags: --expose-gc
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import http2 from "native:http2";
import { duplexPair } from "native:stream";
import tick from "../common/tick.ts";

// This tests that running garbage collection while an Http2Session has
// a write *scheduled*, it will survive that garbage collection.

{
  // This creates a session and schedules a write (for the settings frame).
  let client = http2.connect('http://localhost:80', {
    createConnection: common.mustCall(() => duplexPair()[0])
  });

  // First, wait for any nextTicks() and their responses
  // from the `connect()` call to run.
  tick(10, () => {
    // This schedules a write.
    client.settings(http2.getDefaultSettings());
    client = null;
    globalThis.gc();
  });
}
