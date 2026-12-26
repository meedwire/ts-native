// Port of test/parallel/test-dns-get-server.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import * as common from "../common/index.ts";
import assert from "native:assert";

import { Resolver } from "native:dns";

const resolver = new Resolver();
assert(resolver.getServers().length > 0);
// return undefined
resolver._handle.getServers = common.mustCall();
assert.strictEqual(resolver.getServers().length, 0);
