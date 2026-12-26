// Port of test/parallel/test-net-blocklist.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import * as common from "../common/index.ts";
import net, { type ErrnoException } from "native:net";
import assert from "native:assert";
const blockList = new net.BlockList();
blockList.addAddress('127.0.0.1');
blockList.addAddress('127.0.0.2');

function check(err: ErrnoException) {
  assert.ok(err.code === 'ERR_IP_BLOCKED', err);
}

// Connect without calling dns.lookup
{
  const socket = net.connect({
    port: 9999,
    host: '127.0.0.1',
    blockList,
  });
  socket.on('error', common.mustCall(check));
}

// Connect with single IP returned by dns.lookup
{
  const socket = net.connect({
    port: 9999,
    host: 'localhost',
    blockList,
    lookup: function(_, __, cb) {
      cb(null, '127.0.0.1', 4);
    },
    autoSelectFamily: false,
  });

  socket.on('error', common.mustCall(check));
}

// Connect with autoSelectFamily and single IP
{
  const socket = net.connect({
    port: 9999,
    host: 'localhost',
    blockList,
    lookup: function(_, __, cb) {
      cb(null, [{ address: '127.0.0.1', family: 4 }]);
    },
    autoSelectFamily: true,
  });

  socket.on('error', common.mustCall(check));
}

// Connect with autoSelectFamily and multiple IPs
{
  const socket = net.connect({
    port: 9999,
    host: 'localhost',
    blockList,
    lookup: function(_, __, cb) {
      cb(null, [{ address: '127.0.0.1', family: 4 }, { address: '127.0.0.2', family: 4 }]);
    },
    autoSelectFamily: true,
  });

  socket.on('error', common.mustCall(check));
}
