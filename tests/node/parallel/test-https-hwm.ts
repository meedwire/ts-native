// Port of test/parallel/test-https-hwm.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the listen callback's this is the server; its err parameter (never passed by listen) is optional.
// Test https highWaterMark
import { console } from "native:console";
import process from "native:process";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import https from "native:https";
import * as fixtures from "../common/fixtures.ts";

let counter = 0;

function loadCallback(highWaterMark: number) {
  return common.mustCall(function(res: IncomingMessage) {
    assert.strictEqual(highWaterMark, res.readableHighWaterMark);
    counter--;
    console.log('back from https request. ',
                `highWaterMark = ${res.readableHighWaterMark}`);
    if (counter === 0) {
      httpsServer.close();
      console.log('ok');
    }
    res.resume();
  });
}

// create server
const httpsServer = https.createServer({
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem')
}, common.mustCall(function(req: IncomingMessage, res: ServerResponse) {
  res.writeHead(200, {});
  res.end('ok');
}, 3)).listen(0, common.mustCall(function(this: import("native:https").Server, err?: unknown) {
  console.log(`test https server listening on port ${(this.address() as AddressInfo).port}`);
  assert.ifError(err);

  https.request({
    method: 'GET',
    path: `/${counter++}`,
    host: 'localhost',
    port: (this.address() as AddressInfo).port,
    rejectUnauthorized: false,
    highWaterMark: 128000,
  }, loadCallback(128000)).on('error', common.mustNotCall()).end();

  https.request({
    method: 'GET',
    path: `/${counter++}`,
    host: 'localhost',
    port: (this.address() as AddressInfo).port,
    rejectUnauthorized: false,
    highWaterMark: 0,
  }, loadCallback(0)).on('error', common.mustNotCall()).end();

  https.request({
    method: 'GET',
    path: `/${counter++}`,
    host: 'localhost',
    port: (this.address() as AddressInfo).port,
    rejectUnauthorized: false,
    highWaterMark: undefined,
  }, loadCallback(process.platform === 'win32' ? 16 * 1024 : 64 * 1024)).on('error', common.mustNotCall()).end();
}));
