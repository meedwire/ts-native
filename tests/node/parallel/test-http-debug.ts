// Port of test/parallel/test-http-debug.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted: the sibling test the child runs is the port, test-http-conn-reset.ts (upstream .js).
import process from "native:process";
import "native:string";
import __node_path from "native:path";
import "../common/index.ts";
import assert from "native:assert";
import child_process from "native:child_process";
import path from "native:path";

process.env.NODE_DEBUG = 'http';
const { stderr } = child_process.spawnSync(process.execPath, [
  path.resolve(__node_path.dirname(process.argv[1]), 'test-http-conn-reset.ts'),
], { encoding: 'utf8' });

assert(stderr.match(/Setting the NODE_DEBUG environment variable to 'http' can expose sensitive data \(such as passwords, tokens and authentication headers\) in the resulting log\./),
       stderr);
