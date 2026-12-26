// Typed port of Node's test/fixtures/tls-connect.js (v22.22.2): one shot call
// to connect a TLS client and server based on options to tls.createServer()
// and tls.connect(), so assertions can be made on both ends of the connection.
// The ports import it (port.ts rewrites `require(fixtures.path('tls-connect'))`).
// Typed for TS Native Strong: what tls.connect/tls.createServer throw is kept when it is an
// Error (they throw nothing else), so the ends' err fields are Errors with a code.
import assertModule from "native:assert";
import tlsModule from "native:tls";
import util from "native:util";
import "native:string";
import * as common from "./index.ts";
import * as fixtures from "./fixtures.ts";

// Check if Node was compiled --without-ssl and if so exit early
// as the require of tls will otherwise throw an Error.
if (!common.hasCrypto)
  common.skip("missing crypto");

// Explicitly typed: an assertion function must be called through a declared name (TS2775).
export const assert: typeof assertModule = assertModule;
export const debug = util.debuglog("test");
export const tls = tlsModule;

/** The PEM key, certificate and issuer of a fixture identity (latin1 strings, as 'binary' reads them). */
export interface KeyPair {
  key: string;
  cert: string;
  ca: string;
}

// `root` is the self-signed root of the trust chain, not an intermediate ca.
function load(cert: string, root?: string): KeyPair {
  root = root || cert; // Assume self-signed if no issuer.
  const id = {
    key: fixtures.readKey(cert + "-key.pem", "binary"),
    cert: fixtures.readKey(cert + "-cert.pem", "binary"),
    ca: fixtures.readKey(root + "-cert.pem", "binary"),
  };
  return id;
}

// Pre-load keys from common fixtures for ease of use by tests.
export const keys = {
  agent1: load("agent1", "ca1"),
  agent2: load("agent2", "agent2"),
  agent3: load("agent3", "ca2"),
  agent4: load("agent4", "ca2"),
  agent5: load("agent5", "ca2"),
  agent6: load("agent6", "ca1"),
  agent7: load("agent7", "fake-cnnic-root"),
  agent10: load("agent10", "ca2"),
  ec10: load("ec10", "ca5"),
  ec: load("ec", "ec"),
};

type TLSSocket = import("native:tls").TLSSocket;
type NetServer = import("native:net").Server;

/** An error of either end: Node's errors carry a code (ERR_SSL_...). */
export interface TLSError extends Error {
  code?: string;
}

/** One end of the connection: its socket, its server (server end) and its error. */
export interface End {
  conn?: TLSSocket;
  /** The listening tls.Server (typed as its net.Server base: listen's callback `this`). */
  server?: NetServer;
  /** The 'error' of the socket, or what tls.createServer/tls.connect threw. */
  err?: TLSError;
}

export interface Pair {
  server: End;
  client: End;
}

export interface ConnectOptions {
  server?: import("native:tls").TlsOptions;
  client?: import("native:tls").ConnectionOptions;
}

export function connect(options: ConnectOptions, callback: ((err: TLSError | undefined, pair: Pair, cleanup: () => void) => void) | null): void {
  callback = common.mustCall(callback!);

  const server: End = {};
  const client: End = {};
  const pair: Pair = { server, client };

  try {
    tls.createServer(options.server, function(conn: TLSSocket) {
      server.conn = conn;
      conn.pipe(conn);
      maybeCallback();
    }).listen(0, function(this: NetServer) {
      server.server = this;

      const optClient = util._extend({
        port: (this.address() as import("native:net").AddressInfo).port,
      }, options.client);

      try {
        tls.connect(optClient)
          .on("secureConnect", function(this: TLSSocket) {
            client.conn = this;
            maybeCallback();
          })
          .on("error", function(this: TLSSocket, err: Error) {
            client.err = err;
            client.conn = this;
            maybeCallback();
          });
      } catch (thrown) {
        // tls.connect throws Errors only (validation); Node stores the thrown value as is.
        const err = thrown instanceof Error ? thrown : undefined;
        client.err = err;
        // The server won't get a connection, we are done.
        callback!(err, pair, cleanup);
        callback = null;
      }
    }).on("tlsClientError", function(err: Error, sock: TLSSocket) {
      server.conn = sock;
      server.err = err;
      maybeCallback();
    });
  } catch (thrown) {
    // Invalid options can throw, report the error (tls.createServer throws Errors only).
    const err = thrown instanceof Error ? thrown : undefined;
    pair.server.err = err;
    callback!(err, pair, () => {});
  }

  function maybeCallback(): void {
    if (!callback)
      return;
    if (server.conn && client.conn) {
      const err = pair.client.err || pair.server.err;
      callback(err, pair, cleanup);
      callback = null;
    }
  }

  function cleanup(): void {
    if (server.server)
      server.server.close();
    if (client.conn)
      client.conn.end();
  }
}
