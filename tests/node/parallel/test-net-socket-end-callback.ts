// Port of test/parallel/test-net-socket-end-callback.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: the spread of the argument union is replaced by a branch per arity (the spread does not select an overload).
// Typed: connect forwards the socket.end arguments (callback; data and callback; data, encoding and callback).
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import net from "native:net";
import type { BufferEncoding } from "native:buffer";

const server = net.createServer((socket: Socket) => {
  socket.resume();
}).unref();

server.listen(common.mustCall(() => {
  const connect = (...args: [cb: () => void] | [data: string, cb: () => void] | [data: string, encoding: BufferEncoding, cb: () => void]) => {
    const socket: Socket = net.createConnection((server.address() as AddressInfo).port, () => {
      if (args.length === 1) socket.end(args[0]);
      else if (args.length === 2) socket.end(args[0], args[1]);
      else socket.end(args[0], args[1], args[2]);
    });
  };

  const cb = common.mustCall(3);

  connect(cb);
  connect('foo', cb);
  connect('foo', 'utf8', cb);
}));
