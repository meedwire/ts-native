// Port of test/parallel/test-http-upgrade-advertise.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const tests = [
  { headers: {}, expected: 'regular' },
  { headers: { upgrade: 'h2c' }, expected: 'regular' },
  { headers: { connection: 'upgrade' }, expected: 'regular' },
  { headers: { connection: 'upgrade', upgrade: 'h2c' }, expected: 'upgrade' },
  { headers: { connection: 'upgrade', upgrade: 'h2c' }, expected: 'destroy' },
  { headers: { connection: 'upgrade', upgrade: 'h2c' }, expected: 'regular' },
];

function fire() {
  if (tests.length === 0)
    return server.close();

  const test = tests.shift();

  const done = common.mustCall(function done(result) {
    assert.strictEqual(result, test!.expected);

    fire();
  });

  const req = http.request({
    port: (server.address() as AddressInfo).port,
    path: '/',
    headers: test!.headers
  }, function onResponse(res: IncomingMessage) {
    res.resume();
    done('regular');
  });

  if (test!.expected === 'destroy') {
    req.on('socket', () => req.socket!.on('close', () => {
      server.removeAllListeners('upgrade');
      done('destroy');
    }));
  } else {
    req.on('upgrade', function onUpgrade(res, socket) {
      socket.destroy();
      done('upgrade');
    });
  }

  req.end();
}

const server = http.createServer(function(req: IncomingMessage, res: ServerResponse) {
  res.writeHead(200, {
    Connection: 'upgrade, keep-alive',
    Upgrade: 'h2c'
  });
  res.end('hello world');
}).on('upgrade', function(req, socket) {
  socket.end('HTTP/1.1 101 Switching protocols\r\n' +
             'Connection: upgrade\r\n' +
             'Upgrade: h2c\r\n\r\n' +
             'ohai');
}).listen(0, fire);
