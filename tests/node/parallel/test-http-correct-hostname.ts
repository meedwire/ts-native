// Port of test/parallel/test-http-correct-hostname.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: internal/http.
import "native:string";
import __node_https from "native:https";
/* eslint-disable node-core/crypto-check */
// Flags: --expose-internals
import * as common from "../common/index.ts";
import assert from "native:assert";

const { kOutHeaders } = require('internal/http');

import http from "native:http";
const modules = { http };

if (common.hasCrypto) {
  const https = __node_https;
  modules.https = https;
}

Object.keys(modules).forEach((module) => {
  const doNotCall = common.mustNotCall(
    `${module}.request should not connect to ${module}://example.com%60x.example.com`
  );
  const req = modules[module].request(`${module}://example.com%60x.example.com`, doNotCall);
  assert.deepStrictEqual(req[kOutHeaders].host, [
    'Host',
    'example.com`x.example.com',
  ]);
  req.abort();
});
