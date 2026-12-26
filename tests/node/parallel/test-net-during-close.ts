// Port of test/parallel/test-net-during-close.js (Node v22.22.2): requires are native:* imports and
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
import net from "native:net";

const server = net.createServer(function(socket: Socket) {
  socket.end();
});

server.listen(0, common.mustCall(function(this: import("native:net").Server) {
  /* eslint-disable no-unused-expressions */
  const client = net.createConnection((this.address() as AddressInfo).port);
  server.close();
  // Server connection event has not yet fired client is still attempting to
  // connect. Accessing properties should not throw in this case.
  client.remoteAddress;
  client.remoteFamily;
  client.remotePort;
  // Exit now, do not wait for the client error event.
  process.exit(0);
  /* eslint-enable no-unused-expressions */
}));
