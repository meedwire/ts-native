// Port of test/parallel/test-http2-debug.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import __node_path from "native:path";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import { spawnSyncAndAssert } from "../common/child_process.ts";
import path from "native:path";

spawnSyncAndAssert(process.execPath, [
  path.resolve(__node_path.dirname(process.argv[1]), 'test-http2-ping.ts'),
], {
  env: {
    ...process.env,
    NODE_DEBUG: 'http2',
    NODE_DEBUG_NATIVE: 'http2',
  },
}, {
  trim: true,
  stderr(output) {
    assert.match(output,
                 /Setting the NODE_DEBUG environment variable to 'http2' can expose sensitive data/);
    assert.match(output, /\(such as passwords, tokens and authentication headers\) in the resulting log\.\r?\n/);
    assert.match(output, /Http2Session client \(\d+\) handling data frame for stream \d+\r?\n/);
    assert.match(output, /HttpStream \d+ \(\d+\) \[Http2Session client \(\d+\)\] reading starting\r?\n/);
    assert.match(output, /HttpStream \d+ \(\d+\) \[Http2Session client \(\d+\)\] closed with code 0\r?\n/);
    assert.match(output, /HttpStream \d+ \(\d+\) \[Http2Session server \(\d+\)\] closed with code 0\r?\n/);
    assert.match(output, /HttpStream \d+ \(\d+\) \[Http2Session server \(\d+\)\] tearing down stream\r?\n/);
  },
  stdout: ''
});
