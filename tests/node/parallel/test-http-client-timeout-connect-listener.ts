// Port of test/parallel/test-http-client-timeout-connect-listener.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setTimeout } from "native:timers";
import "native:string";
import type { IncomingMessage, RequestOptions, ServerResponse } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";

// This test ensures that `ClientRequest.prototype.setTimeout()` does
// not add a listener for the `'connect'` event to the socket if the
// socket is already connected.

import assert from "native:assert";
import http from "native:http";
import { URL, Url } from 'native:url';

// Maximum allowed value for timeouts.
const timeout = 2 ** 31 - 1;

const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  res.end();
});

server.listen(0, common.mustCall(() => {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  const options = { port: (server.address() as AddressInfo).port, agent: agent };

  doRequest(options, common.mustCall(() => {
    const req = doRequest(options, common.mustCall(() => {
      agent.destroy();
      server.close();
    }));

    req.on('socket', common.mustCall((socket: Socket) => {
      assert.strictEqual(socket.listenerCount('connect'), 0);
    }));
  }));
}));

function doRequest(options: string | RequestOptions | URL | Url, callback: { (): void | undefined; (): void | undefined; (this: IncomingMessage): void; }) {
  const req = http.get(options, (res: IncomingMessage) => {
    res.on('end', callback);
    res.resume();
  });

  req.setTimeout(timeout);
  return req;
}
