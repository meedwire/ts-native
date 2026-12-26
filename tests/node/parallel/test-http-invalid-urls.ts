// Port of test/parallel/test-http-invalid-urls.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: `modules` is a typed list of {name, get, request} instead of an object indexed by module/fn name (Strong forbids dynamic keys); same calls, same order.
import "native:string";
import __node_https from "native:https";
/* eslint-disable node-core/crypto-check */
import * as common from "../common/index.ts";

import assert from "native:assert";
import http from "native:http";
import type { IncomingMessage } from "native:http";
type Call = (host: string, cb: (res: IncomingMessage) => void) => void;
const modules: { name: string; get: Call; request: Call; }[] = [{
  name: 'http',
  get: (host, cb) => { http.get(host, cb); },
  request: (host, cb) => { http.request(host, cb); },
}];

if (common.hasCrypto) {
  const https = __node_https;
  modules.push({
    name: 'https',
    get: (host, cb) => { https.get(host, cb); },
    request: (host, cb) => { https.request(host, cb); },
  });
}

function test(host: string) {
  (['get', 'request'] as const).forEach((fn) => {
    modules.forEach((mod) => {
      const doNotCall = common.mustNotCall(
        `${mod.name}.${fn} should not connect to ${host}`
      );
      const throws = () => { mod[fn](host, doNotCall); };
      assert.throws(throws, {
        name: 'TypeError',
        code: 'ERR_INVALID_URL'
      });
    });
  });
}

['www.nodejs.org', 'localhost', '127.0.0.1', 'http://:80/'].forEach(test);
