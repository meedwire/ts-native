// Port of test/parallel/test-http-agent-maxsockets.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: computed keys of string-indexed objects go through common.getKey/setKey.
import process from "native:process";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
import Countdown from "../common/countdown.ts";

const agent = new http.Agent({
  keepAlive: true,
  keepAliveMsecs: 1000,
  maxSockets: 2,
  maxFreeSockets: 2
});

const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.end('hello world');
}, 2));

server.keepAliveTimeout = 0;

function get(path: string, callback: ((res: IncomingMessage) => void) | undefined) {
  return http.get({
    host: 'localhost',
    port: (server.address() as AddressInfo).port,
    agent: agent,
    path: path
  }, callback);
}

const countdown = new Countdown(2, () => {
  const freepool = common.getKey(agent.freeSockets, Object.keys(agent.freeSockets)[0])!;
  assert.strictEqual(freepool.length, 2,
                     `expect keep 2 free sockets, but got ${freepool.length}`);
  agent.destroy();
  server.close();
});

function dec() {
  process.nextTick(() => countdown.dec());
}

function onGet(res: IncomingMessage) {
  assert.strictEqual(res.statusCode, 200);
  res.resume();
  res.on('end', common.mustCall(dec));
}

server.listen(0, common.mustCall(() => {
  get('/1', common.mustCall(onGet));
  get('/2', common.mustCall(onGet));
}));
