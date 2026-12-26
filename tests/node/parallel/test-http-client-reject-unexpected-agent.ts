// Port of test/parallel/test-http-client-reject-unexpected-agent.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: createRequest takes any agent value (the test passes invalid ones on purpose and checks ERR_INVALID_ARG_TYPE).
import process from "native:process";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const baseOptions = {
  method: 'GET',
  port: undefined as number | undefined,
  host: common.localhostIPv4,
};

const failingAgentOptions = [
  true,
  'agent',
  {},
  1,
  () => null,
  Symbol(),
];

const acceptableAgentOptions = [
  false,
  undefined,
  null,
  new http.Agent(),
];

const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  res.end('hello');
});

let numberOfResponses = 0;

function createRequest(agent: unknown) {
  const options = Object.assign(baseOptions, { agent });
  // @ts-expect-error: options.agent is any value on purpose (invalid ones must throw ERR_INVALID_ARG_TYPE).
  const request: import("native:http").ClientRequest = http.request(options);
  request.end();
  request.on('response', common.mustCall(() => {
    numberOfResponses++;
    if (numberOfResponses === acceptableAgentOptions.length) {
      server.close();
    }
  }));
}

server.listen(0, baseOptions.host, common.mustCall(function(this: import("native:http").Server) {
  baseOptions.port = (this.address() as AddressInfo).port;

  failingAgentOptions.forEach((agent) => {
    assert.throws(
      () => createRequest(agent),
      {
        code: 'ERR_INVALID_ARG_TYPE',
        name: 'TypeError',
        message: 'The "options.agent" property must be one of Agent-like ' +
                 'Object, undefined, or false.' +
                 common.invalidArgTypeHelper(agent)
      }
    );
  });

  acceptableAgentOptions.forEach((agent) => {
    createRequest(agent);
  });
}));

process.on('exit', () => {
  assert.strictEqual(numberOfResponses, acceptableAgentOptions.length);
});
