// Port of test/parallel/test-net-connect-options-port.js (Node v22.22.2): requires are native:* imports and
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
import "native:string";
import type { AddressInfo, Socket, SocketConnectOpts } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import dns from "native:dns";
import net from "native:net";

// Test wrong type of ports
{
  const portTypeError = {
    code: 'ERR_INVALID_ARG_TYPE',
    name: 'TypeError'
  };

  syncFailToConnect(true, portTypeError);
  syncFailToConnect(false, portTypeError);
  syncFailToConnect([], portTypeError, true);
  syncFailToConnect({}, portTypeError, true);
  syncFailToConnect(null, portTypeError);
}

// Test out of range ports
{
  const portRangeError = {
    code: 'ERR_SOCKET_BAD_PORT',
    name: 'RangeError'
  };

  syncFailToConnect('', portRangeError);
  syncFailToConnect(' ', portRangeError);
  syncFailToConnect('0x', portRangeError, true);
  syncFailToConnect('-0x1', portRangeError, true);
  syncFailToConnect(NaN, portRangeError);
  syncFailToConnect(Infinity, portRangeError);
  syncFailToConnect(-1, portRangeError);
  syncFailToConnect(65536, portRangeError);
}

// Test invalid hints
{
  // connect({hint}, cb) and connect({hint})
  const hints = (dns.ADDRCONFIG | dns.V4MAPPED | dns.ALL) + 42;
  const hintOptBlocks = doConnect([{ port: 42, hints }],
                                  () => common.mustNotCall());
  for (const fn of hintOptBlocks) {
    assert.throws(fn, {
      code: 'ERR_INVALID_ARG_VALUE',
      name: 'TypeError',
      message: /The argument 'hints' is invalid\. Received \d+/
    });
  }
}

// Test valid combinations of connect(port) and connect(port, host)
{
  const expectedConnections = 72;
  let serverConnected = 0;

  const server: import("native:net").Server = net.createServer(common.mustCall((socket: Socket) => {
    socket.end('ok');
    if (++serverConnected === expectedConnections) {
      server.close();
    }
  }, expectedConnections));

  server.listen(0, common.localhostIPv4, common.mustCall(() => {
    const port = (server.address() as AddressInfo).port;

    // Total connections = 3 * 4(canConnect) * 6(doConnect) = 72
    canConnect(port);
    canConnect(String(port));
    canConnect(`0x${port.toString(16)}`);
  }));

  // Try connecting to random ports, but do so once the server is closed
  server.on('close', () => {
    asyncFailToConnect(0);
  });
}

// Every call passes one options object, so `fn.apply(this, args.concat(cb))` is `fn(args[0], cb)` (an overloaded
// function's apply only sees its last overload).
function doConnect(args: [SocketConnectOpts], getCb: (() => (...args: unknown[]) => never) | (() => (...args: unknown[]) => undefined)) {
  return [
    function createConnectionWithCb() {
      return net.createConnection(args[0], getCb())
        .resume();
    },
    function createConnectionWithoutCb() {
      return net.createConnection(args[0])
        .on('connect', getCb())
        .resume();
    },
    function connectWithCb() {
      return net.connect(args[0], getCb())
        .resume();
    },
    function connectWithoutCb() {
      return net.connect(args[0])
        .on('connect', getCb())
        .resume();
    },
    function socketConnectWithCb() {
      const socket = new net.Socket();
      return socket.connect(args[0], getCb())
        .resume();
    },
    function socketConnectWithoutCb() {
      const socket = new net.Socket();
      return socket.connect(args[0])
        .on('connect', getCb())
        .resume();
    },
  ];
}

function syncFailToConnect(port: boolean | never[] | {} | null | string | number, assertErr: { code: string; name: string; }, optOnly?: boolean) {
  const family = 4;
  if (!optOnly) {
    // connect(port, cb) and connect(port)
    // @ts-expect-error: a port of a wrong type or out of range, on purpose (the connect must throw)
    const portArgFunctions = doConnect([{ port, family }],
                                       () => common.mustNotCall());
    for (const fn of portArgFunctions) {
      assert.throws(fn, assertErr, `${fn.name}(${port})`);
    }

    // connect(port, host, cb) and connect(port, host)
    // @ts-expect-error: a port of a wrong type or out of range, on purpose (the connect must throw)
    const portHostArgFunctions = doConnect([{ port,
                                              host: 'localhost',
                                              family }],
                                           () => common.mustNotCall());
    for (const fn of portHostArgFunctions) {
      assert.throws(fn, assertErr, `${fn.name}(${port}, 'localhost')`);
    }
  }
  // connect({port}, cb) and connect({port})
  // @ts-expect-error: a port of a wrong type or out of range, on purpose (the connect must throw)
  const portOptFunctions = doConnect([{ port, family }],
                                     () => common.mustNotCall());
  for (const fn of portOptFunctions) {
    assert.throws(fn, assertErr, `${fn.name}({port: ${port}})`);
  }

  // connect({port, host}, cb) and connect({port, host})
  // @ts-expect-error: a port of a wrong type or out of range, on purpose (the connect must throw)
  const portHostOptFunctions = doConnect([{ port: port,
                                            host: 'localhost',
                                            family: family }],
                                         () => common.mustNotCall());
  for (const fn of portHostOptFunctions) {
    assert.throws(fn,
                  assertErr,
                  `${fn.name}({port: ${port}, host: 'localhost'})`);
  }
}

function canConnect(port: number | string) {
  const noop = () => common.mustCall();
  const family = 4;

  // connect(port, cb) and connect(port)
  const portArgFunctions = doConnect([{ port, family }], noop);
  for (const fn of portArgFunctions) {
    fn();
  }

  // connect(port, host, cb) and connect(port, host)
  const portHostArgFunctions = doConnect([{ port, host: 'localhost', family }],
                                         noop);
  for (const fn of portHostArgFunctions) {
    fn();
  }

  // connect({port}, cb) and connect({port})
  const portOptFunctions = doConnect([{ port, family }], noop);
  for (const fn of portOptFunctions) {
    fn();
  }

  // connect({port, host}, cb) and connect({port, host})
  const portHostOptFns = doConnect([{ port, host: 'localhost', family }],
                                   noop);
  for (const fn of portHostOptFns) {
    fn();
  }
}

function asyncFailToConnect(port: number) {
  const onError = () => common.mustCall((err) => {
    const regexp = /^Error: connect E\w+.+$/;
    assert.match(String(err), regexp);
  });

  const dont = () => common.mustNotCall();
  const family = 4;
  // connect(port, cb) and connect(port)
  const portArgFunctions = doConnect([{ port, family }], dont);
  for (const fn of portArgFunctions) {
    fn().on('error', onError());
  }

  // connect({port}, cb) and connect({port})
  const portOptFunctions = doConnect([{ port, family }], dont);
  for (const fn of portOptFunctions) {
    fn().on('error', onError());
  }

  // connect({port, host}, cb) and connect({port, host})
  const portHostOptFns = doConnect([{ port, host: 'localhost', family }],
                                   dont);
  for (const fn of portHostOptFns) {
    fn().on('error', onError());
  }
}
