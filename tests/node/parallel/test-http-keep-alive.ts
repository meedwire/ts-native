// Port of test/parallel/test-http-keep-alive.js (Node v22.22.2): requires are native:* imports and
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

const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  const body = 'hello world\n';

  res.writeHead(200, { 'Content-Length': body.length });
  res.write(body);
  res.end();
}, 3));

const agent = new http.Agent({ maxSockets: 1 });
const headers = { 'connection': 'keep-alive' };
let name: string;

server.listen(0, common.mustCall(function(this: import("native:http").Server) {
  name = agent.getName({ port: (this.address() as AddressInfo).port });
  http.get({
    path: '/', headers: headers, port: (this.address() as AddressInfo).port, agent: agent
  }, common.mustCall((response: IncomingMessage) => {
    assert.strictEqual(common.getKey(agent.sockets, name)!.length, 1);
    assert.strictEqual(common.getKey(agent.requests, name)!.length, 2);
    response.resume();
  }));

  http.get({
    path: '/', headers: headers, port: (this.address() as AddressInfo).port, agent: agent
  }, common.mustCall((response: IncomingMessage) => {
    assert.strictEqual(common.getKey(agent.sockets, name)!.length, 1);
    assert.strictEqual(common.getKey(agent.requests, name)!.length, 1);
    response.resume();
  }));

  http.get({
    path: '/', headers: headers, port: (this.address() as AddressInfo).port, agent: agent
  }, common.mustCall((response: IncomingMessage) => {
    response.on('end', common.mustCall(() => {
      assert.strictEqual(common.getKey(agent.sockets, name)!.length, 1);
      assert(!(name in agent.requests));
      server.close();
    }));
    response.resume();
  }));
}));

process.on('exit', () => {
  assert(!(name in agent.sockets));
  assert(!(name in agent.requests));
});
