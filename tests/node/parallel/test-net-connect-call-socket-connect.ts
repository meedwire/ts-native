// Port of test/parallel/test-net-connect-call-socket-connect.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo, SocketConnectOpts } from "native:net";
import * as common from "../common/index.ts";

// This test checks that calling `net.connect` internally calls
// `Socket.prototype.connect`.
//
// This is important for people who monkey-patch `Socket.prototype.connect`
// since it's not possible to monkey-patch `net.connect` directly (as the core
// `connect` function is called internally in Node instead of calling the
// `exports.connect` function).
//
// Monkey-patching of `Socket.prototype.connect` is done by - among others -
// most APM vendors, the async-listener module and the
// continuation-local-storage module.
//
// Related:
// - https://github.com/nodejs/node/pull/12342
// - https://github.com/nodejs/node/pull/12852

import net from "native:net";
const Socket = net.Socket;
type Socket = import("native:net").Socket;

// Monkey patch Socket.prototype.connect to check that it's called.
// Socket#connect is one method behind its overloads (Node's `connect(...args)`); `arguments` is the rest list.
interface SocketConnectMethod {
  connect(this: Socket, ...args: (SocketConnectOpts | number | string | ((this: Socket) => void) | undefined)[]): Socket;
}
const orig: SocketConnectMethod["connect"] = Socket.prototype.connect;
Socket.prototype.connect = common.mustCall(function(this: Socket, ...args: Parameters<SocketConnectMethod["connect"]>) {
  return orig.apply(this, args);
});

const server = net.createServer();

server.listen(common.mustCall(function() {
  const port = (server.address() as AddressInfo).port;
  const client: import("native:net").Socket = net.connect({ port }, common.mustCall(function() {
    client.end();
  }));
  client.on('end', common.mustCall(function() {
    server.close();
  }));
}));
