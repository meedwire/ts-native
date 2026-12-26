// Port of test/parallel/test-dns-channel-cancel-promise.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import { promises as dnsPromises } from "native:dns";
import assert from "native:assert";
import dgram from "native:dgram";

const server = dgram.createSocket('udp4');
const resolver = new dnsPromises.Resolver();

server.bind(0, common.mustCall(async () => {
  resolver.setServers([`127.0.0.1:${(server.address() as AddressInfo).port}`]);

  // Single promise
  {
    server.once('message', () => {
      resolver.cancel();
    });

    const hostname = 'example0.org';

    await assert.rejects(
      resolver.resolve4(hostname),
      {
        code: 'ECANCELLED',
        syscall: 'queryA',
        hostname
      }
    );
  }

  // Multiple promises
  {
    server.once('message', () => {
      resolver.cancel();
    });

    const assertions = [];
    const assertionCount = 10;

    for (let i = 1; i <= assertionCount; i++) {
      const hostname = `example${i}.org`;

      assertions.push(
        assert.rejects(
          resolver.resolve4(hostname),
          {
            code: 'ECANCELLED',
            syscall: 'queryA',
            hostname: hostname
          }
        )
      );
    }

    await Promise.all(assertions);
  }

  server.close();
}));
