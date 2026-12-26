// Port of test/parallel/test-https-close.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: connections is a Map<string, Socket> instead of an open object keyed by address (the Strong mode forbids dynamic keys); same bookkeeping (Map imported from native:map).
import { setInterval, setImmediate } from "native:timers";
import "native:string";
import { Map } from "native:map";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import * as fixtures from "../common/fixtures.ts";
import https from "native:https";

const options = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem')
};

const connections = new Map<string, Socket>();

const server = https.createServer(options, (req: IncomingMessage, res: ServerResponse) => {
  const interval = setInterval(() => {
    res.write('data');
  }, 1000);
  interval.unref();
});

server.on('connection', (connection: Socket) => {
  const key = `${connection.remoteAddress}:${connection.remotePort}`;
  connection.on('close', () => {
    connections.delete(key);
  });
  connections.set(key, connection);
});

function shutdown() {
  server.close(common.mustSucceed());

  connections.forEach((connection, key) => {
    connection.destroy();
    connections.delete(key);
  });
}

server.listen(0, () => {
  const requestOptions = {
    hostname: '127.0.0.1',
    port: (server.address() as AddressInfo).port,
    path: '/',
    method: 'GET',
    rejectUnauthorized: false
  };

  const req = https.request(requestOptions, (res: IncomingMessage) => {
    res.on('data', () => {});
    setImmediate(shutdown);
  });
  req.end();
});
