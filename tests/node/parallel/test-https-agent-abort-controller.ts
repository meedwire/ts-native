// Port of test/parallel/test-https-agent-abort-controller.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the 'error' once() resolves with is a system error (ErrnoException[]).
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import https from "native:https";
import { once } from "native:events";
const Agent = https.Agent;
import * as fixtures from "../common/fixtures.ts";

import { getEventListeners } from "native:events";
const agent = new Agent();

const options = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem')
};

const server = https.createServer(options);

server.listen(0, common.mustCall(async () => {
  const port = (server.address() as AddressInfo).port;
  const host = 'localhost';
  const options = {
    port: port,
    host: host,
    rejectUnauthorized: false,
    _agentKey: agent.getName({ port, host })
  };

  async function postCreateConnection() {
    const ac = new AbortController();
    const { signal } = ac;
    const connection = agent.createConnection({ ...options, signal });
    assert.strictEqual(getEventListeners(signal, 'abort').length, 1);
    ac.abort();
    const [ err ] = (await once(connection, 'error')) as import("native:net").ErrnoException[];
    assert.strictEqual(err.name, 'AbortError');
  }

  async function preCreateConnection() {
    const ac = new AbortController();
    const { signal } = ac;
    ac.abort();
    const connection = agent.createConnection({ ...options, signal });
    const [ err ] = (await once(connection, 'error')) as import("native:net").ErrnoException[];
    assert.strictEqual(err.name, 'AbortError');
  }


  async function agentAsParam() {
    const ac = new AbortController();
    const { signal } = ac;
    const request = https.get({
      port: (server.address() as AddressInfo).port,
      path: '/hello',
      agent: agent,
      signal,
    });
    assert.strictEqual(getEventListeners(signal, 'abort').length, 1);
    ac.abort();
    const [ err ] = (await once(request, 'error')) as import("native:net").ErrnoException[];
    assert.strictEqual(err.name, 'AbortError');
  }

  async function agentAsParamPreAbort() {
    const ac = new AbortController();
    const { signal } = ac;
    ac.abort();
    const request = https.get({
      port: (server.address() as AddressInfo).port,
      path: '/hello',
      agent: agent,
      signal,
    });
    assert.strictEqual(getEventListeners(signal, 'abort').length, 0);
    const [ err ] = (await once(request, 'error')) as import("native:net").ErrnoException[];
    assert.strictEqual(err.name, 'AbortError');
  }

  await postCreateConnection();
  await preCreateConnection();
  await agentAsParam();
  await agentAsParamPreAbort();
  server.close();
}));
