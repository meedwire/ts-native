// Typed port of Node's test/common/crypto.js (v22.22.2), the parts the ported
// tests use: hasOpenSSL, hasOpenSSL3 and opensslCli. opensslCli is computed
// when the module loads (Node's getter runs on the first read, which for the
// ports is the import itself). Left out (unused): the key/PEM helpers.
import process from "native:process";
import assert from "native:assert";
import path from "native:path";
import { spawnSync } from "native:child_process";
import "native:string";
import * as common from "./index.ts";

if (!common.hasCrypto) {
  common.skip("missing crypto");
}

// Synthesize OPENSSL_VERSION_NUMBER format with the layout 0xMNN00PPSL
const opensslVersionNumber = (major: number = 0, minor: number = 0, patch: number = 0): number => {
  assert(major >= 0 && major <= 0xf);
  assert(minor >= 0 && minor <= 0xff);
  assert(patch >= 0 && patch <= 0xff);
  return (major << 28) | (minor << 20) | (patch << 4);
};

let OPENSSL_VERSION_NUMBER: number | undefined;
export const hasOpenSSL = (major: number = 0, minor: number = 0, patch: number = 0): boolean => {
  if (!common.hasCrypto) return false;
  if (OPENSSL_VERSION_NUMBER === undefined) {
    const regexp = /(\d+)\.(\d+)\.(\d+)/;
    const match = regexp.exec(process.versions.openssl)!;
    // Node passes the named groups as strings; the comparisons coerce them the same way.
    OPENSSL_VERSION_NUMBER = opensslVersionNumber(Number(match[1]), Number(match[2]), Number(match[3]));
  }
  return OPENSSL_VERSION_NUMBER >= opensslVersionNumber(major, minor, patch);
};

export const hasOpenSSL3 = hasOpenSSL(3);

function findOpensslCli(): string | false {
  let cli: string;
  if (process.config.variables.node_shared_openssl) {
    // Use external command
    cli = "openssl";
  } else {
    // Use command built from sources included in Node.js repository
    cli = path.join(path.dirname(process.execPath), "openssl-cli");
  }

  // Upstream checks `exports.isWindows`, the crypto module's own exports, which is never set:
  // the ".exe" suffix is never added there either.

  const opensslCmd = spawnSync(cli, ["version"]);
  if (opensslCmd.status !== 0 || opensslCmd.error !== undefined) {
    // OpenSSL command cannot be executed
    return false;
  }
  return cli;
}

export const opensslCli = findOpensslCli();
