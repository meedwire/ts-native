// Port of test/parallel/test-net-dns-custom-lookup.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import type { AddressInfo, LookupFunction } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

function check(addressType: number, cb?: (() => void)) {
  const server: import("native:net").Server = net.createServer(function(client) {
    client.end();
    server.close();
    cb && cb();
  });

  const address = addressType === 4 ? common.localhostIPv4 : '::1';
  server.listen(0, address, common.mustCall(function(this: import("native:net").Server) {
    net.connect({
      port: (this.address() as AddressInfo).port,
      host: 'localhost',
      family: addressType,
      lookup: lookup
    }).on('lookup', common.mustCall(function(err, ip, type) {
      assert.strictEqual(err, null);
      assert.strictEqual(address, ip);
      assert.strictEqual(type, addressType);
    }));
  }));

  function lookup(host: string, dnsopts: Parameters<LookupFunction>[1], cb: Parameters<LookupFunction>[2]) {
    dnsopts.family = addressType;

    if (addressType === 4) {
      process.nextTick(function() {
        if (dnsopts.all) {
          cb(null, [{ address: common.localhostIPv4, family: 4 }]);
        } else {
          cb(null, common.localhostIPv4, 4);
        }
      });
    } else {
      process.nextTick(function() {
        if (dnsopts.all) {
          cb(null, [{ address: '::1', family: 6 }]);
        } else {
          cb(null, '::1', 6);
        }
      });
    }
  }
}

check(4, function() {
  common.hasIPv6 && check(6);
});

// Verify that bad lookup() IPs are handled.
{
  net.connect({
    host: 'localhost',
    port: 80,
    lookup(host, dnsopts, cb) {
      if (dnsopts.all) {
        // @ts-expect-error: an entry without an address, on purpose (ERR_INVALID_IP_ADDRESS)
        cb(null, [{ address: undefined, family: 4 }]);
      } else {
        cb(null, undefined, 4);
      }
    }
  }).on('error', common.expectsError({ code: 'ERR_INVALID_IP_ADDRESS' }));
}
