// Port of test/parallel/test-http-agent-timeout.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setTimeout } from "native:timers";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

{
  // Ensure reuse of successful sockets.

  const agent = new http.Agent({ keepAlive: true });

  const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    res.end();
  });

  server.listen(0, common.mustCall(() => {
    let socket: import("native:net").Socket | undefined;
    http.get({ port: (server.address() as AddressInfo).port, agent })
      .on('response', common.mustCall((res: IncomingMessage) => {
        socket = res.socket;
        assert(socket);
        res.resume();
        socket.on('free', common.mustCall(() => {
          http.get({ port: (server.address() as AddressInfo).port, agent })
            .on('response', common.mustCall((res: IncomingMessage) => {
              assert.strictEqual(socket, res.socket);
              assert(socket);
              agent.destroy();
              server.close();
            }));
        }));
      }));
  }));
}

{
  // Ensure that timed-out sockets are not reused.

  const agent = new http.Agent({ keepAlive: true, timeout: 50 });

  const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    res.end();
  });

  server.listen(0, common.mustCall(() => {
    http.get({ port: (server.address() as AddressInfo).port, agent })
      .on('response', common.mustCall((res: IncomingMessage) => {
        const socket = res.socket;
        assert(socket);
        res.resume();
        socket.on('free', common.mustCall(() => {
          socket.on('timeout', common.mustCall(() => {
            http.get({ port: (server.address() as AddressInfo).port, agent })
              .on('response', common.mustCall((res: IncomingMessage) => {
                assert.notStrictEqual(socket, res.socket);
                assert.strictEqual(socket.destroyed, true);
                agent.destroy();
                server.close();
              }));
          }));
        }));
      }));
  }));
}

{
  // Ensure that destroyed sockets are not reused.

  const agent = new http.Agent({ keepAlive: true });

  const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    res.end();
  });

  server.listen(0, common.mustCall(() => {
    let socket: import("native:net").Socket | undefined;
    http.get({ port: (server.address() as AddressInfo).port, agent })
      .on('response', common.mustCall((res: IncomingMessage) => {
        socket = res.socket;
        assert(socket);
        res.resume();
        socket.on('free', common.mustCall(() => {
          socket!.destroy();
          http.get({ port: (server.address() as AddressInfo).port, agent })
            .on('response', common.mustCall((res: IncomingMessage) => {
              assert.notStrictEqual(socket, res.socket);
              assert(socket);
              agent.destroy();
              server.close();
            }));
        }));
      }));
  }));
}

{
  // Ensure custom keepSocketAlive timeout is respected

  const CUSTOM_TIMEOUT = 60;
  const AGENT_TIMEOUT = 50;

  class CustomAgent extends http.Agent {
    keepSocketAlive(socket: Socket) {
      if (!super.keepSocketAlive(socket)) {
        return false;
      }

      socket.setTimeout(CUSTOM_TIMEOUT);
      return true;
    }
  }

  const agent = new CustomAgent({ keepAlive: true, timeout: AGENT_TIMEOUT });

  const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    res.end();
  });

  server.listen(0, common.mustCall(() => {
    http.get({ port: (server.address() as AddressInfo).port, agent })
      .on('response', common.mustCall((res: IncomingMessage) => {
        const socket = res.socket;
        assert(socket);
        res.resume();
        socket.on('free', common.mustCall(() => {
          socket.on('timeout', common.mustCall(() => {
            assert.strictEqual(socket.timeout, CUSTOM_TIMEOUT);
            agent.destroy();
            server.close();
          }));
        }));
      }));
  }));
}
