/** Optional method calls must skip arguments on null and preserve this in finally. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { buildNativeNetwork, runNativeNetwork, type NativeNetworkArch } from "../network/native-network-build";

const fixture = "fixtures/checks/native-abi/optional_method_finally.ts";
const typecheck = spawnSync("bunx", ["tsc", "--ignoreConfig", "--strict", "--noEmit", "--skipLibCheck",
  "--moduleResolution", "bundler", "--module", "esnext", "--target", "es2022",
  fixture, "packages/ts-native-types/index.d.ts"], { encoding: "utf8", timeout: 30000 });
assert.equal(typecheck.status, 0, typecheck.stderr + typecheck.stdout);

const output = resolve("out/network-modules/optional-method-finally");
mkdirSync(output, { recursive: true });
for (const arch of ["arm64", "x86_64"] as NativeNetworkArch[]) {
  const executable = resolve(output, `optional-method-${arch}`);
  buildNativeNetwork(fixture, executable, arch);
  const stdout = runNativeNetwork(executable, "OPTIONAL_METHOD_FINALLY closed=21 receiver=2 args=1", arch);
  assert.doesNotMatch(stdout, /\[runtime\]/);
  console.log(`${arch} ${stdout.trim()}`);
}
