// Port of test/parallel/test-http-agent-keepalive.js (Node v22.22.2): requires are native:* imports and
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
import { setTimeout, setImmediate } from "native:timers";
import "native:string";
import __node__http_agent from "native:http";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
const Agent = __node__http_agent.Agent;

let name: string;

const agent = new Agent({
  keepAlive: true,
  keepAliveMsecs: 1000,
  maxSockets: 5,
  maxFreeSockets: 5
});

const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  if (req.url === '/error') {
    res.destroy();
    return;
  } else if (req.url === '/remote_close') {
    // Cache the socket, close it after a short delay
    const socket = res.connection;
    setImmediate(common.mustCall(() => socket!.end()));
  }
  res.end('hello world');
}, 4));

function get(path: string, callback: ((res: IncomingMessage) => void) | undefined) {
  return http.get({
    host: 'localhost',
    port: (server.address() as AddressInfo).port,
    agent: agent,
    path: path
  }, callback).on('socket', common.mustCall(checkListeners));
}

function checkDataAndSockets(body: { toString: () => unknown; }) {
  assert.strictEqual(body.toString(), 'hello world');
  assert.strictEqual(common.getKey(agent.sockets, name)!.length, 1);
  assert.strictEqual(common.getKey(agent.freeSockets, name)!, undefined);
  assert.strictEqual(agent.totalSocketCount, 1);
}

function second() {
  // Request second, use the same socket
  const req: import("native:http").ClientRequest = get('/second', common.mustCall((res: IncomingMessage) => {
    assert.strictEqual(req.reusedSocket, true);
    assert.strictEqual(res.statusCode, 200);
    res.on('data', checkDataAndSockets);
    res.on('end', common.mustCall(() => {
      assert.strictEqual(common.getKey(agent.sockets, name)!.length, 1);
      assert.strictEqual(common.getKey(agent.freeSockets, name)!, undefined);
      process.nextTick(common.mustCall(() => {
        assert.strictEqual(common.getKey(agent.sockets, name)!, undefined);
        assert.strictEqual(common.getKey(agent.freeSockets, name)!.length, 1);
        assert.strictEqual(agent.totalSocketCount, 1);
        remoteClose();
      }));
    }));
  }));
}

function remoteClose() {
  // Mock remote server close the socket
  const req: import("native:http").ClientRequest = get('/remote_close', common.mustCall((res: IncomingMessage) => {
    assert.strictEqual(req.reusedSocket, true);
    assert.strictEqual(res.statusCode, 200);
    res.on('data', checkDataAndSockets);
    res.on('end', common.mustCall(() => {
      assert.strictEqual(common.getKey(agent.sockets, name)!.length, 1);
      assert.strictEqual(common.getKey(agent.freeSockets, name)!, undefined);
      process.nextTick(common.mustCall(() => {
        assert.strictEqual(common.getKey(agent.sockets, name)!, undefined);
        assert.strictEqual(common.getKey(agent.freeSockets, name)!.length, 1);
        assert.strictEqual(agent.totalSocketCount, 1);
        // Waiting remote server close the socket
        setTimeout(common.mustCall(() => {
          assert.strictEqual(common.getKey(agent.sockets, name)!, undefined);
          assert.strictEqual(common.getKey(agent.freeSockets, name)!, undefined);
          assert.strictEqual(agent.totalSocketCount, 0);
          remoteError();
        }), common.platformTimeout(200));
      }));
    }));
  }));
}

function remoteError() {
  // Remote server will destroy the socket
  const req = get('/error', common.mustNotCall());
  req.on('error', common.mustCall((err) => {
    assert(err);
    assert.strictEqual(err.message, 'socket hang up');
    assert.strictEqual(common.getKey(agent.sockets, name)!.length, 1);
    assert.strictEqual(common.getKey(agent.freeSockets, name)!, undefined);
    assert.strictEqual(agent.totalSocketCount, 1);
    // Wait socket 'close' event emit
    setTimeout(common.mustCall(() => {
      assert.strictEqual(common.getKey(agent.sockets, name)!, undefined);
      assert.strictEqual(common.getKey(agent.freeSockets, name)!, undefined);
      assert.strictEqual(agent.totalSocketCount, 0);
      server.close();
    }), common.platformTimeout(1));
  }));
}

server.listen(0, common.mustCall(() => {
  name = `localhost:${(server.address() as AddressInfo).port}:`;
  // Request first, and keep alive
  const req: import("native:http").ClientRequest = get('/first', common.mustCall((res: IncomingMessage) => {
    assert.strictEqual(req.reusedSocket, false);
    assert.strictEqual(res.statusCode, 200);
    res.on('data', checkDataAndSockets);
    res.on('end', common.mustCall(() => {
      assert.strictEqual(common.getKey(agent.sockets, name)!.length, 1);
      assert.strictEqual(common.getKey(agent.freeSockets, name)!, undefined);
      process.nextTick(common.mustCall(() => {
        assert.strictEqual(common.getKey(agent.sockets, name)!, undefined);
        assert.strictEqual(common.getKey(agent.freeSockets, name)!.length, 1);
        assert.strictEqual(agent.totalSocketCount, 1);
        second();
      }));
    }));
  }));
}));

// Check for listener leaks when reusing sockets.
function checkListeners(socket: Socket) {
  const callback = common.mustCall(() => {
    if (!socket.destroyed) {
      assert.strictEqual(socket.listenerCount('data'), 0);
      assert.strictEqual(socket.listenerCount('drain'), 0);
      // Sockets have freeSocketErrorListener.
      assert.strictEqual(socket.listenerCount('error'), 1);
      // Sockets have onReadableStreamEnd.
      assert.strictEqual(socket.listenerCount('end'), 1);
    }

    socket.off('free', callback);
    socket.off('close', callback);
  });
  assert.strictEqual(socket.listenerCount('error'), 1);
  assert.strictEqual(socket.listenerCount('end'), 2);
  socket.once('free', callback);
  socket.once('close', callback);
}
