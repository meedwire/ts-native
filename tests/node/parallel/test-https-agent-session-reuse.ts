// Port of test/parallel/test-https-agent-session-reuse.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: clientSessions is a Map<string, Buffer | undefined> (Strong mode forbids open objects keyed by name), the queue items are typed, and res.socket is narrowed to TLSSocket with an instanceof guard.
import process from "native:process";
import "native:string";
import { Map } from "native:map";
import type { Buffer } from "native:buffer";
import { TLSSocket } from "native:tls";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";

if (!common.hasCrypto)
  common.skip('missing crypto');

import https from "native:https";
import crypto from "native:crypto";
import * as fixtures from "../common/fixtures.ts";

const options = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem')
};

const ca = fixtures.readKey('ca1-cert.pem');

interface QueueItem {
  name: string;
  method: string;
  path: string;
  servername: string;
  ciphers?: string;
  ca: Buffer;
  port: number;
  agent?: import("native:https").Agent;
}

const clientSessions = new Map<string, Buffer | undefined>();
let serverRequests = 0;

const agent = new https.Agent({
  maxCachedSessions: 1
});

const server: import("native:https").Server = https.createServer(options, function(req: IncomingMessage, res: ServerResponse) {
  if (req.url === '/drop-key')
    server.setTicketKeys(crypto.randomBytes(48));

  serverRequests++;
  res.end('ok');
}).listen(0, function(this: import("native:http").Server) {
  const queue: QueueItem[] = [
    {
      name: 'first',

      method: 'GET',
      path: '/',
      servername: 'agent1',
      ca: ca,
      port: (this.address() as AddressInfo).port
    },
    {
      name: 'first-reuse',

      method: 'GET',
      path: '/',
      servername: 'agent1',
      ca: ca,
      port: (this.address() as AddressInfo).port
    },
    {
      name: 'cipher-change',

      method: 'GET',
      path: '/',
      servername: 'agent1',

      // Choose different cipher to use different cache entry
      ciphers: 'AES256-SHA',
      ca: ca,
      port: (this.address() as AddressInfo).port
    },
    // Change the ticket key to ensure session is updated in cache
    {
      name: 'before-drop',

      method: 'GET',
      path: '/drop-key',
      servername: 'agent1',
      ca: ca,
      port: (this.address() as AddressInfo).port
    },

    // Ticket will be updated starting from this
    {
      name: 'after-drop',

      method: 'GET',
      path: '/',
      servername: 'agent1',
      ca: ca,
      port: (this.address() as AddressInfo).port
    },
    {
      name: 'after-drop-reuse',

      method: 'GET',
      path: '/',
      servername: 'agent1',
      ca: ca,
      port: (this.address() as AddressInfo).port
    },
  ];

  function request() {
    const options = queue.shift();
    options!.agent = agent;
    https.request(options!, function(res: IncomingMessage) {
      assert.ok(res.socket instanceof TLSSocket);
      clientSessions.set(options!.name, res.socket.getSession());

      res.resume();
      res.on('end', function() {
        if (queue.length !== 0)
          return request();
        server.close();
      });
    }).end();
  }
  request();
});

process.on('exit', function() {
  assert.strictEqual(serverRequests, 6);
  assert.strictEqual(clientSessions.get('first')!.toString('hex'),
                     clientSessions.get('first-reuse')!.toString('hex'));
  assert.notStrictEqual(clientSessions.get('first')!.toString('hex'),
                        clientSessions.get('cipher-change')!.toString('hex'));
  assert.notStrictEqual(clientSessions.get('first')!.toString('hex'),
                        clientSessions.get('before-drop')!.toString('hex'));
  assert.notStrictEqual(clientSessions.get('cipher-change')!.toString('hex'),
                        clientSessions.get('before-drop')!.toString('hex'));
  assert.notStrictEqual(clientSessions.get('before-drop')!.toString('hex'),
                        clientSessions.get('after-drop')!.toString('hex'));
  assert.strictEqual(clientSessions.get('after-drop')!.toString('hex'),
                     clientSessions.get('after-drop-reuse')!.toString('hex'));
});
