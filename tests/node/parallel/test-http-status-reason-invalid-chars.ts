// Port of test/parallel/test-http-status-reason-invalid-chars.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
import Countdown from "../common/countdown.ts";

function explicit(req: IncomingMessage, res: ServerResponse) {
  assert.throws(() => {
    res.writeHead(200, 'OK\r\nContent-Type: text/html\r\n');
  }, /Invalid character in statusMessage/);

  assert.throws(() => {
    res.writeHead(200, 'OK\u010D\u010AContent-Type: gotcha\r\n');
  }, /Invalid character in statusMessage/);

  res.statusMessage = 'OK';
  res.end();
}

function implicit(req: IncomingMessage, res: ServerResponse) {
  assert.throws(() => {
    res.statusMessage = 'OK\r\nContent-Type: text/html\r\n';
    res.writeHead(200);
  }, /Invalid character in statusMessage/);
  res.statusMessage = 'OK';
  res.end();
}

const server: import("native:http").Server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  if (req.url === '/explicit') {
    explicit(req, res);
  } else {
    implicit(req, res);
  }
}).listen(0, common.mustCall(() => {
  const hostname = 'localhost';
  const countdown = new Countdown(2, () => server.close());
  const url = `http://${hostname}:${(server.address() as AddressInfo).port}`;
  const check = common.mustCall((res: IncomingMessage) => {
    assert.notStrictEqual(res.headers['content-type'], 'text/html');
    assert.notStrictEqual(res.headers['content-type'], 'gotcha');
    countdown.dec();
  }, 2);
  http.get(`${url}/explicit`, check).end();
  http.get(`${url}/implicit`, check).end();
}));
