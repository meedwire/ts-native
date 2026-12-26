// Port of test/parallel/test-http-createConnection.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Copyright Joyent, Inc. and other Node contributors.
//
// Permission is hereby granted, free of charge, to any person obtaining a
// copy of this software and associated documentation files (the
// "Software"), to deal in the Software without restriction, including
// without limitation the rights to use, copy, modify, merge, publish,
// distribute, sublicense, and/or sell copies of the Software, and to permit
// persons to whom the Software is furnished to do so, subject to the
// following conditions:
//
// The above copyright notice and this permission notice shall be included
// in all copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
// OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
// MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN
// NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
// DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
// OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE
// USE OR OTHER DEALINGS IN THE SOFTWARE.
import process from "native:process";
import { setImmediate } from "native:timers";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";
import net from "native:net";
import assert from "native:assert";

// Adapted for TS Native Strong: the createConnection functions are typed as
// RequestOptions.createConnection (options and the Node-style callback).
type CreateConnection = NonNullable<import("native:http").RequestOptions["createConnection"]>;
type Oncreate = (error: Error | null, socket?: import("native:net").Socket) => void;

function commonHttpGet(fn: CreateConnection | undefined) {
  if (typeof fn === 'function') {
    fn = common.mustCall(fn);
  }
  return new Promise((resolve, reject) => {
    http.get({ createConnection: fn }, (res: IncomingMessage) => {
      resolve(res);
    }).on('error', (err) => {
      reject(err);
    });
  });
}

const server: import("native:http").Server = http.createServer(common.mustCall(function(req: IncomingMessage, res: ServerResponse) {
  res.end();
}, 4)).listen(0, '127.0.0.1', async () => {
  await commonHttpGet(createConnection);
  await commonHttpGet(createConnectionAsync);
  await commonHttpGet(createConnectionBoth1);
  await commonHttpGet(createConnectionBoth2);

  // Errors
  await assert.rejects(() => commonHttpGet(createConnectionError), {
    message: 'sync'
  });
  await assert.rejects(() => commonHttpGet(createConnectionAsyncError), {
    message: 'async'
  });

  server.close();
});

function createConnection() {
  return net.createConnection((server.address() as AddressInfo).port, '127.0.0.1');
}

function createConnectionAsync(options: import("native:http").RequestOptions, cb: Oncreate) {
  setImmediate(function() {
    cb(null, net.createConnection((server.address() as AddressInfo).port, '127.0.0.1'));
  });
}

function createConnectionBoth1(options: import("native:http").RequestOptions, cb: Oncreate) {
  const socket = net.createConnection((server.address() as AddressInfo).port, '127.0.0.1');
  setImmediate(function() {
    cb(null, socket);
  });
  return socket;
}

function createConnectionBoth2(options: import("native:http").RequestOptions, cb: Oncreate) {
  const socket = net.createConnection((server.address() as AddressInfo).port, '127.0.0.1');
  cb(null, socket);
  return socket;
}

function createConnectionError(options: import("native:http").RequestOptions, cb: Oncreate) {
  throw new Error('sync');
}

function createConnectionAsyncError(options: import("native:http").RequestOptions, cb: Oncreate) {
  process.nextTick(cb, new Error('async'));
}
