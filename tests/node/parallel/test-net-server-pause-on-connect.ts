// Port of test/parallel/test-net-server-pause-on-connect.js (Node v22.22.2): requires are native:* imports and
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
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";
const msg = 'test';
let stopped = true;
let server1Sock: Socket;


const server1ConnHandler = (socket: Socket) => {
  socket.on('data', function(data) {
    if (stopped) {
      assert.fail('data event should not have happened yet');
    }

    assert.strictEqual(data.toString(), msg);
    socket.end();
    server1.close();
  });

  server1Sock = socket;
};

const server1 = net.createServer({ pauseOnConnect: true }, server1ConnHandler);

const server2ConnHandler = (socket: Socket) => {
  socket.on('data', function(data) {
    assert.strictEqual(data.toString(), msg);
    socket.end();
    server2.close();

    assert.strictEqual(server1Sock.bytesRead, 0);
    server1Sock.resume();
    stopped = false;
  });
};

const server2 = net.createServer({ pauseOnConnect: false }, server2ConnHandler);

server1.listen(0, function(this: import("native:net").Server) {
  const clientHandler = common.mustCall(function() {
    server2.listen(0, function(this: import("native:net").Server) {
      net.createConnection({ port: (this.address() as AddressInfo).port }).write(msg);
    });
  });
  net.createConnection({ port: (this.address() as AddressInfo).port }).write(msg, clientHandler);
});

process.on('exit', function() {
  assert.strictEqual(stopped, false);
});
