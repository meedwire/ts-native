// Port of test/parallel/test-http-max-header-size.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: skipped. The test spawns process.execPath with Node CLI switches (--max-http-header-size, -p/-pe); in a native program execPath is the program itself, so it would re-run this file and spawn again without end (fork bomb). Not a ts-native bug.
import process from "native:process";
import "native:string";
import * as common from "../common/index.ts";
import assert from "native:assert";
import { spawnSync } from "native:child_process";
import http from "native:http";

common.skip('process.execPath is this program, not a JS interpreter: the Node CLI switches cannot run');

assert.strictEqual(http.maxHeaderSize, 16 * 1024);
const child = spawnSync(process.execPath, ['--max-http-header-size=10', '-p',
                                           'http.maxHeaderSize']);
assert.strictEqual(+child.stdout.toString().trim(), 10);
