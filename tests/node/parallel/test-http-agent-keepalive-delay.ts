// Port of test/parallel/test-http-agent-keepalive-delay.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: createConnection's options are typed with the socket options the agent adds.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
import { Agent } from "native:http";

const agent = new Agent({
  keepAlive: true,
  keepAliveMsecs: 1000,
});

const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.end('ok');
}));

server.listen(0, common.mustCall(() => {
  const createConnection = agent.createConnection;
  agent.createConnection = (options: import("native:http").RequestOptions & { keepAlive?: boolean; keepAliveInitialDelay?: number }, ...args) => {
    assert.strictEqual(options.keepAlive, true);
    assert.strictEqual(options.keepAliveInitialDelay, agent.keepAliveMsecs);
    return createConnection.call(agent, options, ...args);
  };
  http.get({
    host: 'localhost',
    port: (server.address() as AddressInfo).port,
    agent: agent,
    path: '/'
  }, common.mustCall((res: IncomingMessage) => {
    // for emit end event
    res.on('data', () => {});
    res.on('end', () => {
      server.close();
    });
  }));
}));
