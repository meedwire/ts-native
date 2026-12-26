// Port of test/parallel/test-net-normalize-args.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: internal/net.
// Flags: --expose-internals
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";
const { normalizedArgsSymbol } = require('internal/net');

function validateNormalizedArgs(input: never[] | { port: number; }[] | ((((message?: string | Error) => never) | { port: number; })[]), output: ({} | null)[]) {
  const args = net._normalizeArgs(input);

  assert.deepStrictEqual(args, output);
  assert.strictEqual(args[normalizedArgsSymbol], true);
}

// Test creation of normalized arguments.
const res = [{}, null];
res[normalizedArgsSymbol] = true;
validateNormalizedArgs([], res);
res[0]!.port = 1234;
validateNormalizedArgs([{ port: 1234 }], res);
res[1] = assert.fail;
validateNormalizedArgs([{ port: 1234 }, assert.fail], res);

// Connecting to the server should fail with a standard array.
{
  const server = net.createServer(common.mustNotCall('should not connect'));

  server.listen(common.mustCall(() => {
    const port = (server.address() as AddressInfo).port;
    const socket = new net.Socket();

    assert.throws(() => {
      socket.connect([{ port }, assert.fail]);
    }, {
      code: 'ERR_MISSING_ARGS'
    });
    server.close();
  }));
}

// Connecting to the server should succeed with a normalized array.
{
  const server: import("native:net").Server = net.createServer(common.mustCall((connection: Socket) => {
    connection.end();
    server.close();
  }));

  server.listen(common.mustCall(() => {
    const port = (server.address() as AddressInfo).port;
    const socket = new net.Socket();
    const args = net._normalizeArgs([{ port }, common.mustCall()]);

    socket.connect(args);
  }));
}
