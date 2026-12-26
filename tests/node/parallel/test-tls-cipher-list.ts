// Port of test/parallel/test-tls-cipher-list.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: ts-native-types declares crypto.constants as number-valued; defaultCoreCipherList is a string at runtime, String() keeps it.
// Adaptation: skipped. The test spawns process.execPath with Node CLI switches (cipher-list switches, -p/-pe); in a native program execPath is the program itself, so it would re-run this file and spawn again without end (fork bomb). Not a ts-native bug.
import process from "native:process";
import type { Buffer } from "native:buffer";
import "native:string";
import __node_child_process from "native:child_process";
import __node_crypto from "native:crypto";
import * as common from "../common/index.ts";

common.skip('process.execPath is this program, not a JS interpreter: the Node CLI switches cannot run');

if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
const spawn = __node_child_process.spawn;
const defaultCoreList = String(__node_crypto.constants.defaultCoreCipherList);

function doCheck(arg: string[], expression: string, check: string) {
  let out = '';
  arg = arg.concat([
    '-pe',
    expression,
  ]);
  spawn(process.execPath, arg, {})
    .on('error', common.mustNotCall())
    .stdout!.on('data', function(chunk: Buffer) {
      out += chunk;
    }).on('end', function() {
      assert.strictEqual(out.trim(), check);
    }).on('error', common.mustNotCall());
}

// Test the default unmodified version
doCheck([], 'crypto.constants.defaultCipherList', defaultCoreList);
doCheck([], 'tls.DEFAULT_CIPHERS', defaultCoreList);

// Test the command line switch by itself
doCheck(['--tls-cipher-list=ABC'], 'crypto.constants.defaultCipherList', 'ABC');
doCheck(['--tls-cipher-list=ABC'], 'tls.DEFAULT_CIPHERS', 'ABC');
