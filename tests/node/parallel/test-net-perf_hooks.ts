// Port of test/parallel/test-net-perf_hooks.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import * as tmpdir from "../common/tmpdir.ts";
import assert from "native:assert";
import net from "native:net";

tmpdir.refresh();

import { PerformanceObserver } from "native:perf_hooks";

const entries = [];

const obs = new PerformanceObserver(common.mustCallAtLeast((items) => {
  entries.push(...items.getEntries());
}));

obs.observe({ type: 'net' });

{
  const server = net.createServer(common.mustCall((socket: Socket) => {
    socket.destroy();
  }));

  server.listen(0, common.mustCall(async () => {
    await new Promise((resolve, reject) => {
      const socket = net.connect((server.address() as AddressInfo).port);
      socket.on('end', resolve);
      socket.on('error', reject);
    });
    server.close();
  }));
}

{
  const server = net.createServer(common.mustCall((socket: Socket) => {
    socket.destroy();
  }));

  server.listen(common.PIPE, common.mustCall(async () => {
    await new Promise((resolve, reject) => {
      const socket = net.connect(common.PIPE);
      socket.on('end', resolve);
      socket.on('error', reject);
    });
    server.close();
  }));
}

process.on('exit', () => {
  assert.strictEqual(entries.length, 1);
  for (const entry of entries) {
    assert.strictEqual(entry.name, 'connect');
    assert.strictEqual(entry.entryType, 'net');
    assert.strictEqual(typeof entry.startTime, 'number');
    assert.strictEqual(typeof entry.duration, 'number');
    assert.strictEqual(!!entry.detail.host, true);
    assert.strictEqual(!!entry.detail.port, true);
  }
});
