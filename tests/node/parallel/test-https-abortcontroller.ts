// Port of test/parallel/test-https-abortcontroller.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the listen promise gives the port and the server; the 'error' once() gives is a system error (ErrnoException[]).
import process from "native:process";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import * as fixtures from "../common/fixtures.ts";
import https from "native:https";
import assert from "native:assert";
import { once, getEventListeners } from "native:events";

const options = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem')
};

// Check async post-aborted
(async () => {
  const { port, server } = await new Promise<{ port: number; server: import("native:https").Server }>((resolve) => {
    const server = https.createServer(options, () => {});
    server.listen(0, () => resolve({ port: (server.address() as AddressInfo).port, server }));
  });
  try {
    const ac = new AbortController();
    const req = https.request({
      host: 'localhost',
      port,
      path: '/',
      method: 'GET',
      rejectUnauthorized: false,
      signal: ac.signal,
    });
    assert.strictEqual(getEventListeners(ac.signal, 'abort').length, 1);
    process.nextTick(() => ac.abort());
    const [ err ] = (await once(req, 'error')) as import("native:net").ErrnoException[];
    assert.strictEqual(err.name, 'AbortError');
    assert.strictEqual(err.code, 'ABORT_ERR');
  } finally {
    server.close();
  }
})().then(common.mustCall());

// Check sync post-aborted signal
(async () => {
  const { port, server } = await new Promise<{ port: number; server: import("native:https").Server }>((resolve) => {
    const server = https.createServer(options, () => {});
    server.listen(0, () => resolve({ port: (server.address() as AddressInfo).port, server }));
  });
  try {
    const ac = new AbortController();
    const { signal } = ac;
    const req = https.request({
      host: 'localhost',
      port,
      path: '/',
      method: 'GET',
      rejectUnauthorized: false,
      signal,
    });
    assert.strictEqual(getEventListeners(ac.signal, 'abort').length, 1);
    ac.abort();
    const [ err ] = (await once(req, 'error')) as import("native:net").ErrnoException[];
    assert.strictEqual(err.name, 'AbortError');
    assert.strictEqual(err.code, 'ABORT_ERR');
  } finally {
    server.close();
  }
})().then(common.mustCall());

// Check pre-aborted signal
(async () => {
  const { port, server } = await new Promise<{ port: number; server: import("native:https").Server }>((resolve) => {
    const server = https.createServer(options, () => {});
    server.listen(0, () => resolve({ port: (server.address() as AddressInfo).port, server }));
  });
  try {
    const ac = new AbortController();
    const { signal } = ac;
    ac.abort();
    const req = https.request({
      host: 'localhost',
      port,
      path: '/',
      method: 'GET',
      rejectUnauthorized: false,
      signal,
    });
    assert.strictEqual(getEventListeners(ac.signal, 'abort').length, 0);
    const [ err ] = (await once(req, 'error')) as import("native:net").ErrnoException[];
    assert.strictEqual(err.name, 'AbortError');
    assert.strictEqual(err.code, 'ABORT_ERR');
  } finally {
    server.close();
  }
})().then(common.mustCall());
