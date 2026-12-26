// Port of test/parallel/test-tls-enable-trace-cli.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: internal/test/binding.
// Flags: --expose-internals
import { console } from "native:console";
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

const child = fork(process.argv[1], ['test'], {
  silent: true,
  execArgv: ['--trace-tls']
});

let stdout = '';
let stderr = '';
child.stdout.setEncoding('utf8');
child.stderr.setEncoding('utf8');
child.stdout.on('data', (data: string) => stdout += data);
child.stderr.on('data', (data: string) => stderr += data);
child.on('close', common.mustCall((code, signal) => {
  // For debugging and observation of actual trace output.
  console.log(stderr);

  assert.strictEqual(code, 0);
  assert.strictEqual(signal, null);
  assert.strictEqual(stdout.trim(), '');
  assert.match(stderr, /Warning: Enabling --trace-tls can expose sensitive/);
  assert.match(stderr, /Sent (?:TLS )?Record/);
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
      key: keys.agent6.key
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
