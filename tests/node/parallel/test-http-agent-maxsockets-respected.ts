// Port of test/parallel/test-http-agent-maxsockets-respected.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: computed keys of string-indexed objects go through common.getKey/setKey.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import Countdown from "../common/countdown.ts";

// This test ensures that the `maxSockets` value for `http.Agent` is respected.
// https://github.com/nodejs/node/issues/4050

import assert from "native:assert";
import http from "native:http";

const MAX_SOCKETS = 2;

const agent = new http.Agent({
  keepAlive: true,
  keepAliveMsecs: 1000,
  maxSockets: MAX_SOCKETS,
  maxFreeSockets: 2
});

const server = http.createServer(
  common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    res.end('hello world');
  }, 6)
);

const countdown = new Countdown(6, () => server.close());

function get(path: string, callback: ((res: IncomingMessage) => void) | undefined) {
  return http.get(
    {
      host: 'localhost',
      port: (server.address() as AddressInfo).port,
      agent: agent,
      path: path
    },
    callback
  );
}

server.listen(
  0,
  common.mustCall(() => {
    for (let i = 0; i < 6; i++) {
      const request = get('/1', common.mustCall());
      request.on(
        'response',
        common.mustCall(() => {
          request.abort();
          const sockets = common.getKey(agent.sockets, Object.keys(agent.sockets)[0])!;
          assert(sockets.length <= MAX_SOCKETS);
          countdown.dec();
        })
      );
    }
  })
);
