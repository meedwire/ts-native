// Port of test/parallel/test-http-keep-alive-close-on-header.js (Node v22.22.2): requires are native:* imports and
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
// Adapted for TS Native Strong: computed keys of string-indexed objects go through common.getKey/setKey.
import process from "native:process";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const body = 'hello world\n';
const headers = { 'connection': 'keep-alive' };

const server = http.createServer(function(req: IncomingMessage, res: ServerResponse) {
  res.writeHead(200, { 'Content-Length': body.length, 'Connection': 'close' });
  res.write(body);
  res.end();
});

let connectCount = 0;


server.listen(0, function(this: import("native:http").Server) {
  const agent = new http.Agent({ maxSockets: 1 });
  const name = agent.getName({ port: (this.address() as AddressInfo).port });
  let request: import("native:http").ClientRequest = http.request({
    method: 'GET',
    path: '/',
    headers: headers,
    port: (this.address() as AddressInfo).port,
    agent: agent
  }, function(res: IncomingMessage) {
    assert.strictEqual(common.getKey(agent.sockets, name)!.length, 1);
    res.resume();
  });
  request.on('socket', function(s) {
    s.on('connect', function() {
      connectCount++;
    });
  });
  request.end();

  request = http.request({
    method: 'GET',
    path: '/',
    headers: headers,
    port: (this.address() as AddressInfo).port,
    agent: agent
  }, function(res: IncomingMessage) {
    assert.strictEqual(common.getKey(agent.sockets, name)!.length, 1);
    res.resume();
  });
  request.on('socket', function(s) {
    s.on('connect', function() {
      connectCount++;
    });
  });
  request.end();
  request = http.request({
    method: 'GET',
    path: '/',
    headers: headers,
    port: (this.address() as AddressInfo).port,
    agent: agent
  }, function(response: IncomingMessage) {
    response.on('end', function() {
      assert.strictEqual(common.getKey(agent.sockets, name)!.length, 1);
      server.close();
    });
    response.resume();
  });
  request.on('socket', function(s) {
    s.on('connect', function() {
      connectCount++;
    });
  });
  request.end();
});

process.on('exit', function() {
  assert.strictEqual(connectCount, 3);
});
