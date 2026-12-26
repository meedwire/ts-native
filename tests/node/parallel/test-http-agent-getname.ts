// Port of test/parallel/test-http-agent-getname.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: getName gets invalid families on purpose (@ts-expect-error).
import "native:string";
import "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

import * as tmpdir from "../common/tmpdir.ts";

const agent = new http.Agent();

// Default to localhost
assert.strictEqual(
  agent.getName({
    port: 80,
    localAddress: '192.168.1.1'
  }),
  'localhost:80:192.168.1.1'
);

// empty argument
assert.strictEqual(
  agent.getName(),
  'localhost::'
);

// empty options
assert.strictEqual(
  agent.getName({}),
  'localhost::'
);

// pass all arguments
assert.strictEqual(
  agent.getName({
    host: '0.0.0.0',
    port: 80,
    localAddress: '192.168.1.1'
  }),
  '0.0.0.0:80:192.168.1.1'
);

// unix socket
const socketPath = tmpdir.resolve('foo', 'bar');
assert.strictEqual(
  agent.getName({
    socketPath
  }),
  `localhost:::${socketPath}`
);

for (const family of [0, null, undefined, 'bogus'])
  // @ts-expect-error: invalid family values on purpose (0, null, undefined, 'bogus' must not reach the name).
  assert.strictEqual(agent.getName({ family }), 'localhost::');

for (const family of [4, 6])
  assert.strictEqual(agent.getName({ family }), `localhost:::${family}`);
