// Port of test/parallel/test-net-connect-custom-lookup-non-string-address.mjs (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: lookup parameters are annotated (Node leaves them untyped).
import "native:string";
import * as common from "../common/index.ts";
import net from "native:net";
import { describe, it } from "native:test";

const brokenCustomLookup = (_hostname: string, options: { family?: number }, callback: (err: Error | null, address: string[], family?: number) => void) => {
  // Incorrectly return an array of IPs instead of a string.
  callback(null, ['127.0.0.1'], options.family);
};

describe('when family is ipv4', () => {
  it('socket emits an error when lookup does not return a string', (t: { assert: { strictEqual: (arg0: string | undefined, arg1: string) => void; }; }, done: () => void) => {
    const options = {
      host: 'example.com',
      port: 80,
      lookup: brokenCustomLookup,
      family: 4
    };

    const socket = net.connect(options, common.mustNotCall());
    socket.on('error', (err) => {
      t.assert.strictEqual(err.code, 'ERR_INVALID_IP_ADDRESS');

      done();
    });
  });
});

describe('when family is ipv6', () => {
  it('socket emits an error when lookup does not return a string', (t: { assert: { strictEqual: (arg0: string | undefined, arg1: string) => void; }; }, done: () => void) => {
    const options = {
      host: 'example.com',
      port: 80,
      lookup: brokenCustomLookup,
      family: 6
    };

    const socket = net.connect(options, common.mustNotCall());
    socket.on('error', (err) => {
      t.assert.strictEqual(err.code, 'ERR_INVALID_IP_ADDRESS');

      done();
    });
  });
});
