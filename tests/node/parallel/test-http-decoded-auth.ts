// Port of test/parallel/test-http-decoded-auth.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { URL } from "native:url";
import "native:string";
import type { AddressInfo } from "native:net";
import "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const testCases = [
  {
    username: 'test@test"',
    password: '123456^',
    expected: 'dGVzdEB0ZXN0IjoxMjM0NTZe'
  },
  {
    username: 'test%40test',
    password: '123456',
    expected: 'dGVzdEB0ZXN0OjEyMzQ1Ng=='
  },
  {
    username: 'not%3Agood',
    password: 'god',
    expected: 'bm90Omdvb2Q6Z29k'
  },
  {
    username: 'not%22good',
    password: 'g%5Eod',
    expected: 'bm90Imdvb2Q6Z15vZA=='
  },
  {
    username: 'test1234::::',
    password: 'mypass',
    expected: 'dGVzdDEyMzQ6Ojo6Om15cGFzcw=='
  },
];

for (const testCase of testCases) {
  const server: import("native:http").Server = http.createServer(function(request, response) {
    // The correct authorization header is be passed
    assert.strictEqual(request.headers.authorization, `Basic ${testCase.expected}`);
    response.writeHead(200, {});
    response.end('ok');
    server.close();
  });

  server.listen(0, function(this: import("native:http").Server) {
    // make the request
    const url = new URL(`http://${testCase.username}:${testCase.password}@localhost:${(this.address() as AddressInfo).port}`);
    http.request(url).end();
  });
}
