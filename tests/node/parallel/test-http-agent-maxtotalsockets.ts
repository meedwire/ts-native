// Port of test/parallel/test-http-agent-maxtotalsockets.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: the call that passes an invalid argument on purpose is marked @ts-expect-error.
// Adapted for TS Native Strong: computed keys of string-indexed objects go through common.getKey/setKey.
import "native:string";
import type { IncomingMessage, Server, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
import Countdown from "../common/countdown.ts";

assert.throws(() => new http.Agent({
  // @ts-expect-error: a non-number maxTotalSockets (the test checks the error)
  maxTotalSockets: 'test',
}), {
  code: 'ERR_INVALID_ARG_TYPE',
  name: 'TypeError',
  message: 'The "maxTotalSockets" argument must be of type number. ' +
    "Received type string ('test')",
});

[-1, 0, NaN].forEach((item) => {
  assert.throws(() => new http.Agent({
    maxTotalSockets: item,
  }), {
    code: 'ERR_OUT_OF_RANGE',
    name: 'RangeError',
  });
});

assert.ok(new http.Agent({
  maxTotalSockets: Infinity,
}));

function start(param: { maxTotalSockets?: number; maxSockets?: number } = {}) {
  const { maxTotalSockets, maxSockets } = param;

  const agent = new http.Agent({
    keepAlive: true,
    keepAliveMsecs: 1000,
    maxTotalSockets,
    maxSockets,
    maxFreeSockets: 3
  });

  const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    res.end('hello world');
  }, 6));
  const server2 = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    res.end('hello world');
  }, 6));

  server.keepAliveTimeout = 0;
  server2.keepAliveTimeout = 0;

  const countdown = new Countdown(12, () => {
    assert.strictEqual(getRequestCount(), 0);
    agent.destroy();
    server.close();
    server2.close();
  });

  function handler(s: Server) {
    for (let i = 0; i < 6; i++) {
      http.get({
        host: 'localhost',
        port: (s.address() as AddressInfo).port,
        agent,
        path: `/${i}`,
      }, common.mustCall((res: IncomingMessage) => {
        assert.strictEqual(res.statusCode, 200);
        res.resume();
        res.on('end', common.mustCall(() => {
          for (const key of Object.keys(agent.sockets)) {
            assert(common.getKey(agent.sockets, key)!.length <= maxSockets!);
          }
          assert(getTotalSocketsCount() <= maxTotalSockets!);
          countdown.dec();
        }));
      }));
    }
  }

  function getTotalSocketsCount() {
    let num = 0;
    for (const key of Object.keys(agent.sockets)) {
      num += common.getKey(agent.sockets, key)!.length;
    }
    return num;
  }

  function getRequestCount() {
    let num = 0;
    for (const key of Object.keys(agent.requests)) {
      num += common.getKey(agent.requests, key)!.length;
    }
    return num;
  }

  server.listen(0, common.mustCall(() => handler(server)));
  server2.listen(0, common.mustCall(() => handler(server2)));
}

// If maxTotalSockets is larger than maxSockets,
// then the origin check will be skipped
// when the socket is removed.
[{
  maxTotalSockets: 2,
  maxSockets: 3,
}, {
  maxTotalSockets: 3,
  maxSockets: 2,
}, {
  maxTotalSockets: 2,
  maxSockets: 2,
}].forEach(start);
