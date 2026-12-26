// Port of test/parallel/test-http-keepalive-override.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setImmediate } from "native:timers";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";

import http from "native:http";

const server: import("native:http").Server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  res.end('ok');
}).listen(0, common.mustCall(() => {
  const agent = new http.Agent({
    keepAlive: true,
    maxSockets: 5,
    maxFreeSockets: 2
  });

  const keepSocketAlive = agent.keepSocketAlive;
  const reuseSocket = agent.reuseSocket;

  let called = 0;
  let expectedSocket: Socket;
  agent.keepSocketAlive = common.mustCall((socket: Socket) => {
    assert(socket);

    called++;
    if (called === 1) {
      return false;
    } else if (called === 2) {
      expectedSocket = socket;
      return keepSocketAlive.call(agent, socket);
    }

    assert.strictEqual(socket, expectedSocket);
    return false;
  }, 3);

  agent.reuseSocket = common.mustCall((socket, req) => {
    assert.strictEqual(socket, expectedSocket);
    assert(req);

    return reuseSocket.call(agent, socket, req);
  }, 1);

  function req(callback: { (): void | undefined; (): void | undefined; (): void | undefined; (...args: never[]): void; }) {
    http.request({
      method: 'GET',
      path: '/',
      agent,
      port: (server.address() as AddressInfo).port
    }, common.mustCall((res: IncomingMessage) => {
      res.resume();
      res.once('end', common.mustCall(() => {
        setImmediate(callback);
      }));
    })).end();
  }

  // Should destroy socket instead of keeping it alive
  req(common.mustCall(() => {
    // Should keep socket alive
    req(common.mustCall(() => {
      // Should reuse the socket
      req(common.mustCall(() => {
        server.close();
      }));
    }));
  }));
}));
