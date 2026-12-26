// Port of test/parallel/test-tls-connect-hwm-option.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";
import * as fixtures from "../common/fixtures.ts";

const pem = (n: string) => fixtures.readKey(`${n}.pem`);

let clients = 0;

const server: import("native:tls").Server = tls.createServer({
  key: pem('agent1-key'),
  cert: pem('agent1-cert')
}, common.mustCall(() => {
  if (--clients === 0)
    server.close();
}, 3));

server.listen(0, common.mustCall(() => {
  clients++;
  const highBob: import("native:tls").TLSSocket = tls.connect({
    port: (server.address() as AddressInfo).port,
    rejectUnauthorized: false,
    highWaterMark: 128000,
  }, common.mustCall(() => {
    assert.strictEqual(highBob.readableHighWaterMark, 128000);
    highBob.end();
  }));

  clients++;
  const defaultHighBob: import("native:tls").TLSSocket = tls.connect({
    port: (server.address() as AddressInfo).port,
    rejectUnauthorized: false,
    highWaterMark: undefined,
  }, common.mustCall(() => {
    assert.strictEqual(defaultHighBob.readableHighWaterMark, process.platform === 'win32' ? 16 * 1024 : 64 * 1024);
    defaultHighBob.end();
  }));

  clients++;
  const zeroHighBob: import("native:tls").TLSSocket = tls.connect({
    port: (server.address() as AddressInfo).port,
    rejectUnauthorized: false,
    highWaterMark: 0,
  }, common.mustCall(() => {
    assert.strictEqual(zeroHighBob.readableHighWaterMark, 0);
    zeroHighBob.end();
  }));
}));
