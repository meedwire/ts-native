// Port of test/parallel/test-tls-wrap-econnreset-pipe.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import * as common from "../common/index.ts";
import assert from "native:assert";
import tls from "native:tls";
import net from "native:net";
import { fork } from "native:child_process";
import * as tmpdir from "../common/tmpdir.ts";
// The CommonJS module body: it returns early at the top level.
function moduleBody() {
if (!common.hasCrypto)
  common.skip('missing crypto');

// Run in a child process because the PIPE file descriptor stays open until
// Node.js completes, blocking the tmpdir and preventing cleanup.

if (process.argv[2] !== 'child') {
  // Parent
  tmpdir.refresh();

  // Run test
  const child = fork(process.argv[1], ['child'], { stdio: 'inherit' });
  child.on('exit', common.mustCall(function(code) {
    assert.strictEqual(code, 0);
  }));

  return;
}

// Child
const server: import("native:net").Server = net.createServer((c) => {
  c.end();
}).listen(common.PIPE, common.mustCall(() => {
  let errored = false;
  tls.connect({ path: common.PIPE })
    .once('error', common.mustCall((e) => {
      assert.strictEqual(e.code, 'ECONNRESET');
      assert.strictEqual(e.path, common.PIPE);
      assert.strictEqual(e.port, undefined);
      assert.strictEqual(e.host, undefined);
      assert.strictEqual(e.localAddress, undefined);
      server.close();
      errored = true;
    }))
    .on('close', common.mustCall(() => {
      assert.strictEqual(errored, true);
    }));
}));
}
moduleBody();
