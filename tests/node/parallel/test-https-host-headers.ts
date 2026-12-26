// Port of test/parallel/test-https-host-headers.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: falsy non-boolean setHost values are passed on purpose (@ts-expect-error).
// Typed: the listen callback's this is the server; its err parameter (never passed by listen) is optional.
import "native:string";
import __node_util from "native:util";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import * as fixtures from "../common/fixtures.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import https from "native:https";
const debug = __node_util.debuglog('test');

let counter = 0;

const httpsServer = https.createServer({
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem'),
}, common.mustCall(function(this: import("native:http").Server, req: IncomingMessage, res: ServerResponse) {
  debug(`Got request: ${req.headers.host} ${req.url}`);
  if (req.url!.startsWith('/setHostFalse')) {
    assert.strictEqual(req.headers.host, undefined);
  } else {
    assert.strictEqual(
      req.headers.host, `localhost:${(this.address() as AddressInfo).port}`,
      `Wrong host header for req[${req.url}]: ${req.headers.host}`);
  }
  res.writeHead(200, {});
  res.end('ok');
}, 6)).listen(0, common.mustCall(function(this: import("native:https").Server, err?: unknown) {
  debug(`test https server listening on port ${(this.address() as AddressInfo).port}`);
  assert.ifError(err);
  https.get({
    method: 'GET',
    path: `/${counter++}`,
    host: 'localhost',
    port: (this.address() as AddressInfo).port,
    rejectUnauthorized: false,
  }, cb).on('error', common.mustNotCall());

  https.request({
    method: 'GET',
    path: `/${counter++}`,
    host: 'localhost',
    port: (this.address() as AddressInfo).port,
    rejectUnauthorized: false,
  }, cb).on('error', common.mustNotCall()).end();

  https.request({
    method: 'POST',
    path: `/${counter++}`,
    host: 'localhost',
    port: (this.address() as AddressInfo).port,
    rejectUnauthorized: false,
  }, cb).on('error', common.mustNotCall()).end();

  https.request({
    method: 'PUT',
    path: `/${counter++}`,
    host: 'localhost',
    port: (this.address() as AddressInfo).port,
    rejectUnauthorized: false,
  }, cb).on('error', common.mustNotCall()).end();

  https.request({
    method: 'DELETE',
    path: `/${counter++}`,
    host: 'localhost',
    port: (this.address() as AddressInfo).port,
    rejectUnauthorized: false,
  }, cb).on('error', common.mustNotCall()).end();

  https.get({
    method: 'GET',
    path: `/setHostFalse${counter++}`,
    host: 'localhost',
    setHost: false,
    port: (this.address() as AddressInfo).port,
    rejectUnauthorized: false,
  }, cb).on('error', common.mustNotCall());

  https.request({
    method: 'GET',
    path: `/${counter++}`,
    host: 'localhost',
    setHost: true,
    // agent: false,
    port: (this.address() as AddressInfo).port,
    rejectUnauthorized: false,
  }, cb).on('error', common.mustNotCall()).end();

  // @ts-expect-error: a falsy non-boolean setHost on purpose (0 / null act as false).
  https.get({
    method: 'GET',
    path: `/setHostFalse${counter++}`,
    host: 'localhost',
    setHost: 0,
    port: (this.address() as AddressInfo).port,
    rejectUnauthorized: false,
  }, cb).on('error', common.mustNotCall());
// @ts-expect-error: a falsy non-boolean setHost on purpose (0 / null act as false).

  https.get({
    method: 'GET',
    path: `/setHostFalse${counter++}`,
    host: 'localhost',
    setHost: null,
    port: (this.address() as AddressInfo).port,
    rejectUnauthorized: false,
  }, cb).on('error', common.mustNotCall());
}));

const cb = common.mustCall(function(res: IncomingMessage) {
  counter--;
  debug(`back from https request. counter = ${counter}`);
  if (counter === 0) {
    httpsServer.close();
    debug('ok');
  }
  res.resume();
}, 9);
