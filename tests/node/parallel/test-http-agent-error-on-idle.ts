// Port of test/parallel/test-http-agent-error-on-idle.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: computed keys of string-indexed objects go through common.getKey/setKey.
import process from "native:process";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
const Agent = http.Agent;

const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.end('hello world');
}, 2));

server.listen(0, () => {
  const agent = new Agent({ keepAlive: true });

  const requestParams = {
    host: 'localhost',
    port: (server.address() as AddressInfo).port,
    agent: agent,
    path: '/'
  };

  const socketKey = agent.getName(requestParams);

  http.get(requestParams, common.mustCall((res: IncomingMessage) => {
    assert.strictEqual(res.statusCode, 200);
    res.resume();
    res.on('end', common.mustCall(() => {
      process.nextTick(common.mustCall(() => {
        const freeSockets = common.getKey(agent.freeSockets, socketKey)!;
        // Expect a free socket on socketKey
        assert.strictEqual(freeSockets.length, 1);

        // Generate a random error on the free socket
        const freeSocket = freeSockets[0];
        freeSocket.emit('error', new Error('ECONNRESET: test'));

        http.get(requestParams, done);
      }));
    }));
  }));

  function done() {
    // Expect the freeSockets pool to be empty
    assert.strictEqual(Object.keys(agent.freeSockets).length, 0);

    agent.destroy();
    server.close();
  }
});
