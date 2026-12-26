// Port of test/parallel/test-net-server-async-dispose.mjs (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setTimeout, clearTimeout } from "native:timers";
import "native:string";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";
import { describe, it } from "native:test";

describe('net.Server[Symbol.asyncDispose]()', () => {
  it('should close the server', async () => {
    const server = net.createServer();
    const timeoutRef = setTimeout(common.mustNotCall(), 2 ** 31 - 1);

    server.listen(0, common.mustCall(async () => {
      await server[Symbol.asyncDispose]().then(common.mustCall());
      assert.strictEqual(server.address(), null);
      clearTimeout(timeoutRef);
    }));

    server.on('close', common.mustCall());
  });

  it('should resolve even if the server is already closed', async () => {
    const server = net.createServer();
    const timeoutRef = setTimeout(common.mustNotCall(), 2 ** 31 - 1);

    server.listen(0, common.mustCall(async () => {
      await server[Symbol.asyncDispose]().then(common.mustCall());
      await server[Symbol.asyncDispose]().then(common.mustCall(), common.mustNotCall());
      clearTimeout(timeoutRef);
    }));
  });
});
