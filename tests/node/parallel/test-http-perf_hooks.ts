// Port of test/parallel/test-http-perf_hooks.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

import { PerformanceObserver } from "native:perf_hooks";
const entries = [];
const obs = new PerformanceObserver(common.mustCallAtLeast((items) => {
  entries.push(...items.getEntries());
}));

obs.observe({ type: 'http' });

const expected = 'Post Body For Test';
const makeRequest = (options) => {
  return new Promise((resolve, reject) => {
    http.request(options, common.mustCall((res: IncomingMessage) => {
      resolve();
    })).on('error', reject).end(options.data);
  });
};

const server = new http.Server(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  let result = '';

  req.setEncoding('utf8');
  req.on('data', function(chunk: string) {
    result += chunk;
  });

  req.on('end', common.mustCall(function() {
    assert.strictEqual(result, expected);
    res.writeHead(200);
    res.end('hello world\n');
  }));
}, 2));

server.listen(0, common.mustCall(async () => {
  await Promise.all([
    makeRequest({
      port: (server.address() as AddressInfo).port,
      path: '/',
      method: 'POST',
      data: expected
    }),
    makeRequest({
      port: (server.address() as AddressInfo).port,
      path: '/',
      method: 'POST',
      data: expected
    }),
  ]);
  server.close();
}));

process.on('exit', () => {
  let numberOfHttpClients = 0;
  let numberOfHttpRequests = 0;
  for (const entry of entries) {
    assert.strictEqual(entry.entryType, 'http');
    assert.strictEqual(typeof entry.startTime, 'number');
    assert.strictEqual(typeof entry.duration, 'number');
    if (entry.name === 'HttpClient') {
      numberOfHttpClients++;
    } else if (entry.name === 'HttpRequest') {
      numberOfHttpRequests++;
    }
    assert.strictEqual(typeof entry.detail.req.method, 'string');
    assert.strictEqual(typeof entry.detail.req.url, 'string');
    assert.strictEqual(typeof entry.detail.req.headers, 'object');
    assert.strictEqual(typeof entry.detail.res.statusCode, 'number');
    assert.strictEqual(typeof entry.detail.res.statusMessage, 'string');
    assert.strictEqual(typeof entry.detail.res.headers, 'object');
  }
  assert.strictEqual(numberOfHttpClients, 2);
  assert.strictEqual(numberOfHttpRequests, 2);
});
