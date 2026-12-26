// Port of test/parallel/test-tls-enable-keylog-cli.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { console } from "native:console";
import process from "native:process";
import "native:string";
import * as __fixture_tls_connect from "../common/fixtures-tls-connect.ts";
import * as common from "../common/index.ts";
import * as fixtures from "../common/fixtures.ts";
import assert from "native:assert";
import fs from "native:fs";
import { fork } from "native:child_process";
import * as tmpdir from "../common/tmpdir.ts";
// The CommonJS module body: it returns early at the top level.
function moduleBody() {
if (!common.hasCrypto) common.skip('missing crypto');

if (process.argv[2] === 'test')
  return test();
tmpdir.refresh();
const file = tmpdir.resolve('keylog.log');

const child = fork(process.argv[1], ['test'], {
  execArgv: ['--tls-keylog=' + file]
});

child.on('close', common.mustCall((code, signal) => {
  assert.strictEqual(code, 0);
  assert.strictEqual(signal, null);
  const log = fs.readFileSync(file, 'utf8').trim().split('\n');
  // Both client and server should log their secrets,
  // so we should have two identical lines in the log
  assert.strictEqual(log.length, 2);
  assert.strictEqual(log[0], log[1]);
}));

function test() {
  const {
    connect, keys
  } = __fixture_tls_connect;

  connect({
    client: {
      checkServerIdentity: (servername, cert) => { },
      ca: `${keys.agent1.cert}\n${keys.agent6.ca}`,
    },
    server: {
      cert: keys.agent6.cert,
      key: keys.agent6.key,
      // Number of keylog events is dependent on protocol version
      maxVersion: 'TLSv1.2',
    },
  }, common.mustCall((err, pair, cleanup) => {
    if (pair.server.err) {
      console.trace('server', pair.server.err);
    }
    if (pair.client.err) {
      console.trace('client', pair.client.err);
    }
    assert.ifError(pair.server.err);
    assert.ifError(pair.client.err);

    return cleanup();
  }));
}
}
moduleBody();
