// Port of test/parallel/test-dns-channel-cancel.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import { Resolver } from "native:dns";
import assert from "native:assert";
import dgram from "native:dgram";

const server = dgram.createSocket('udp4');
const resolver = new Resolver();

const desiredQueries = 11;
let finishedQueries = 0;

server.bind(0, common.mustCall(async () => {
  resolver.setServers([`127.0.0.1:${(server.address() as AddressInfo).port}`]);

  const callback = common.mustCall((err, res) => {
    assert.strictEqual(err.code, 'ECANCELLED');
    assert.strictEqual(err.syscall, 'queryA');
    assert.strictEqual(err.hostname, `example${finishedQueries}.org`);

    finishedQueries++;
    if (finishedQueries === desiredQueries) {
      server.close();
    }
  }, desiredQueries);

  const next = (...args) => {
    callback(...args);

    server.once('message', () => {
      resolver.cancel();
    });

    // Multiple queries
    for (let i = 1; i < desiredQueries; i++) {
      resolver.resolve4(`example${i}.org`, callback);
    }
  };

  server.once('message', () => {
    resolver.cancel();
  });

  // Single query
  resolver.resolve4('example0.org', next);
}));
