// Port of test/parallel/test-http2-server-sessionerror.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: internal/http2/util, internal/http2/core.
// Flags: --expose-internals
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import http2 from "native:http2";
import assert from "native:assert";
const { kSocket } = require('internal/http2/util');
const { ServerHttp2Session } = require('internal/http2/core');

const server = http2.createServer();
server.on('stream', common.mustNotCall());

let test = 0;

server.on('session', common.mustCall((session) => {
  assert.strictEqual(session instanceof ServerHttp2Session, true);
  switch (++test) {
    case 1:
      server.on('error', common.mustNotCall());
      session.on('error', common.expectsError({
        name: 'Error',
        message: 'test'
      }));
      session[kSocket].emit('error', new Error('test'));
      break;
    case 2:
      // If the server does not have a socketError listener,
      // error will be silent on the server but will close
      // the session
      session[kSocket].emit('error', new Error('test'));
      break;
  }
}, 2));

server.on('sessionError', common.mustCall((err, session) => {
  assert.strictEqual(err.name, 'Error');
  assert.strictEqual(err.message, 'test');
  assert.strictEqual(session instanceof ServerHttp2Session, true);
}, 2));

server.listen(0, common.mustCall(() => {
  const url = `http://localhost:${(server.address() as AddressInfo).port}`;
  http2.connect(url)
    .on('error', common.mustCall((err) => {
      if (err.code !== 'ECONNRESET') {
        assert.strictEqual(err.code, 'ERR_HTTP2_SESSION_ERROR');
        assert.strictEqual(err.message, 'Session closed with error code 2');
      }
    }))
    .on('close', () => {
      server.removeAllListeners('error');
      http2.connect(url)
      .on('error', common.mustCall((err) => {
        if (err.code !== 'ECONNRESET') {
          assert.strictEqual(err.code, 'ERR_HTTP2_SESSION_ERROR');
          assert.strictEqual(err.message, 'Session closed with error code 2');
        }
      }))
        .on('close', () => server.close());
    });
}));
