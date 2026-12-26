// Port of test/parallel/test-tls-env-bad-extra-ca.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the forked child has stderr (silent: true pipes it).
// Setting NODE_EXTRA_CA_CERTS to non-existent file emits a warning
import process from "native:process";
import "native:string";
import __node_child_process from "native:child_process";
import * as common from "../common/index.ts";
import assert from "native:assert";
import * as fixtures from "../common/fixtures.ts";
import tls from "native:tls";
// The CommonJS module body: it returns early at the top level.
function moduleBody() {
if (!common.hasCrypto)
  common.skip('missing crypto');
const fork = __node_child_process.fork;

if (process.env.CHILD) {
  // This will try to load the extra CA certs, and emit a warning when it fails.
  return tls.createServer({});
}

const env = {
  ...process.env,
  CHILD: 'yes',
  NODE_EXTRA_CA_CERTS: `${fixtures.fixturesDir}/no-such-file-exists-🐢`,
};

const opts = {
  env: env,
  silent: true,
};
let stderr = '';

fork(process.argv[1], opts)
  .on('exit', common.mustCall(function(status) {
    // Check that client succeeded in connecting.
    assert.strictEqual(status, 0);
  }))
  .on('close', common.mustCall(function() {
    // TODO(addaleax): Make `SafeGetenv` work like `process.env`
    // encoding-wise
    if (!common.isWindows) {
      const re = /Warning: Ignoring extra certs from.*no-such-file-exists-🐢.* load failed:.*No such file or directory/;
      assert.match(stderr, re);
    }
  }))
  .stderr!.setEncoding('utf8').on('data', function(str: string) {
    stderr += str;
  });
}
moduleBody();
