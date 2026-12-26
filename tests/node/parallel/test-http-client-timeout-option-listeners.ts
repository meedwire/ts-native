// Port of test/parallel/test-http-client-timeout-option-listeners.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: computed keys of string-indexed objects go through common.getKey/setKey.
import process from "native:process";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";
import assert from "native:assert";

const agent = new http.Agent({ keepAlive: true });

const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  res.end('');
});

// Maximum allowed value for timeouts
const timeout = 2 ** 31 - 1;

const options = {
  agent,
  method: 'GET',
  port: undefined as number | undefined,
  host: common.localhostIPv4,
  path: '/',
  timeout: timeout
};

server.listen(0, options.host, common.mustCall(() => {
  options.port = (server.address() as AddressInfo).port;
  doRequest(common.mustCall((numListeners: number) => {
    assert.strictEqual(numListeners, 3);
    doRequest(common.mustCall((numListeners: number) => {
      assert.strictEqual(numListeners, 3);
      server.close();
      agent.destroy();
    }));
  }));
}));

function doRequest(cb: (numListeners: number) => void) {
  http.request(options, common.mustCall((response: IncomingMessage) => {
    const sockets = common.getKey(agent.sockets, `${options.host}:${options.port}:`)!;
    assert.strictEqual(sockets.length, 1);
    const socket = sockets[0];
    const numListeners = socket.listeners('timeout').length;
    response.resume();
    response.once('end', common.mustCall(() => {
      process.nextTick(cb, numListeners);
    }));
  })).end();
}
