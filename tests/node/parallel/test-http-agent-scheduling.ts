// Port of test/parallel/test-http-agent-scheduling.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: the callbacks are typed (a port arrives as the response body, a string);
// the invalid scheduling on purpose is marked @ts-expect-error, err.code is read with common.errorCode.
import process from "native:process";
import "native:string";
import type { Agent, IncomingMessage, RequestListener, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
import { URL } from 'native:url';

function createServer(count: number) {
  // @ts-expect-error: upstream passes the count as a second argument, which createServer ignores
  return http.createServer(common.mustCallAtLeast((req: IncomingMessage, res: ServerResponse) => {
    // Return the remote port number used for this connection.
    res.end(req.socket.remotePort!.toString(10));
  }), count);
}

function makeRequest(url: string | URL, agent: Agent, callback: (port: string) => void) {
  http
    .request(url, { agent }, (res: IncomingMessage) => {
      let data = '';
      res.setEncoding('ascii');
      res.on('data', (c: string) => {
        data += c;
      });
      res.on('end', () => {
        process.nextTick(callback, data);
      });
    })
    .end();
}

function bulkRequest(url: string | URL, agent: Agent, done: (ports: string[]) => void) {
  const ports: string[] = [];
  let count = agent.maxSockets;

  for (let i = 0; i < agent.maxSockets; i++) {
    makeRequest(url, agent, callback);
  }

  function callback(port: string) {
    count -= 1;
    ports.push(port);
    if (count === 0) {
      done(ports);
    }
  }
}

function defaultTest() {
  const server = createServer(8);
  server.listen(0, onListen);

  function onListen() {
    const url = `http://localhost:${(server.address() as AddressInfo).port}`;
    const agent = new http.Agent({
      keepAlive: true,
      maxSockets: 5
    });

    bulkRequest(url, agent, (ports) => {
      makeRequest(url, agent, (port) => {
        assert.strictEqual(ports[ports.length - 1], port);
        makeRequest(url, agent, (port) => {
          assert.strictEqual(ports[ports.length - 1], port);
          makeRequest(url, agent, (port) => {
            assert.strictEqual(ports[ports.length - 1], port);
            server.close();
            agent.destroy();
          });
        });
      });
    });
  }
}

function fifoTest() {
  const server = createServer(8);
  server.listen(0, onListen);

  function onListen() {
    const url = `http://localhost:${(server.address() as AddressInfo).port}`;
    const agent = new http.Agent({
      keepAlive: true,
      maxSockets: 5,
      scheduling: 'fifo'
    });

    bulkRequest(url, agent, (ports: unknown[]) => {
      makeRequest(url, agent, (port) => {
        assert.strictEqual(ports[0], port);
        makeRequest(url, agent, (port) => {
          assert.strictEqual(ports[1], port);
          makeRequest(url, agent, (port) => {
            assert.strictEqual(ports[2], port);
            server.close();
            agent.destroy();
          });
        });
      });
    });
  }
}

function lifoTest() {
  const server = createServer(8);
  server.listen(0, onListen);

  function onListen() {
    const url = `http://localhost:${(server.address() as AddressInfo).port}`;
    const agent = new http.Agent({
      keepAlive: true,
      maxSockets: 5,
      scheduling: 'lifo'
    });

    bulkRequest(url, agent, (ports) => {
      makeRequest(url, agent, (port) => {
        assert.strictEqual(ports[ports.length - 1], port);
        makeRequest(url, agent, (port) => {
          assert.strictEqual(ports[ports.length - 1], port);
          makeRequest(url, agent, (port) => {
            assert.strictEqual(ports[ports.length - 1], port);
            server.close();
            agent.destroy();
          });
        });
      });
    });
  }
}

function badSchedulingOptionTest() {
  try {
    new http.Agent({
      keepAlive: true,
      maxSockets: 5,
      // @ts-expect-error: an invalid scheduling on purpose (the test checks the error)
      scheduling: 'filo'
    });
  } catch (err) {
    assert.strictEqual(common.errorCode(err), 'ERR_INVALID_ARG_VALUE');
    assert.strictEqual(
      err instanceof Error ? err.message : undefined,
      "The argument 'scheduling' must be one of: 'fifo', 'lifo'. " +
        "Received 'filo'"
    );
  }
}

defaultTest();
fifoTest();
lifoTest();
badSchedulingOptionTest();
