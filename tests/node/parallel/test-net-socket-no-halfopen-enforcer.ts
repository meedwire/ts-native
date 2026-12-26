// Port of test/parallel/test-net-socket-no-halfopen-enforcer.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import "../common/index.ts";

// This test ensures that `net.Socket` does not inherit the no-half-open
// enforcer from `stream.Duplex`.

import { Socket } from "native:net";
import { strictEqual } from "native:assert";

const socket = new Socket({ allowHalfOpen: false });
strictEqual(socket.listenerCount('end'), 1);
