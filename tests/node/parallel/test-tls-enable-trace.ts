// Port of test/parallel/test-tls-enable-trace.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: internal/test/binding.
// Flags: --expose-internals
import process from "native:process";
import "native:string";
import * as __fixture_tls_connect from "../common/fixtures-tls-connect.ts";
import * as common from "../common/index.ts";
import * as fixtures from "../common/fixtures.ts";
import assert from "native:assert";
import { fork } from "native:child_process";
// The CommonJS module body: it returns early at the top level.
function moduleBody() {
if (!common.hasCrypto) common.skip('missing crypto');

if (process.argv[2] === 'test')
  return test();

const binding = require('internal/test/binding').internalBinding;

if (!binding('tls_wrap').HAVE_SSL_TRACE)
  return common.skip('no SSL_trace() compiled into openssl');

const child = fork(process.argv[1], ['test'], { silent: true });

let stderr = '';
child.stderr.setEncoding('utf8');
child.stderr.on('data', (data: string) => stderr += data);
child.on('close', common.mustCall(() => {
  assert.match(stderr, /Received (?:TLS )?Record/);
  assert.match(stderr, /ClientHello/);
}));

// For debugging and observation of actual trace output.
child.stderr.pipe(process.stderr);
child.stdout.pipe(process.stdout);

child.on('exit', common.mustCall((code) => {
  assert.strictEqual(code, 0);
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
      enableTrace: true,
    },
  }, common.mustCall((err, pair, cleanup) => {
    pair.client.conn.enableTrace();

    return cleanup();
  }));
}
}
moduleBody();
