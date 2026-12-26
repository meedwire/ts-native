// Port of test/parallel/test-http2-https-fallback.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: server.address() is an AddressInfo once listening.
// Adaptation: the 'request' listener of a server with `allowHTTP1` gets `Http2ServerRequest | IncomingMessage` (and the
// matching responses), so `onRequest` takes the unions and reads the ALPN protocol from the socket of each (the session
// socket for HTTP/2) and `writeHead`s each kind of response; `onSession` takes the old `this` ({ cleanup, server }) as its first parameter
// (no `bind`/`call`); the JSON the server sends
// is parsed as its typed shape (`JSON.parse<T>`).
import { JSON } from "native:json";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import * as fixtures from "../common/fixtures.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import { strictEqual, ok } from "native:assert";
import { createSecureContext } from "native:tls";
import { createSecureServer, connect, Http2ServerRequest, Http2ServerResponse } from "native:http2";
import type { ClientHttp2Session, Http2SecureServer, IncomingHttpHeaders, IncomingHttpStatusHeader } from "native:http2";
import { get } from "native:https";
import { parse } from "native:url";
import { connect as tls, TLSSocket } from "native:tls";
import { Duplex } from "native:stream";

const countdown = (count: number, done: () => void) => () => --count === 0 && done();

const key = fixtures.readKey('agent8-key.pem');
const cert = fixtures.readKey('agent8-cert.pem');
const ca = fixtures.readKey('fake-startcom-root-cert.pem');

const clientOptions = { secureContext: createSecureContext({ ca }) };

interface Reply { alpnProtocol: string | false | null | undefined; httpVersion: string; }

function onRequest(request: Http2ServerRequest | IncomingMessage, response: Http2ServerResponse | ServerResponse) {
  const socket = request instanceof Http2ServerRequest ? request.stream.session!.socket : request.socket;
  const alpnProtocol = socket instanceof TLSSocket ? socket.alpnProtocol : undefined;
  if (response instanceof Http2ServerResponse) response.writeHead(200, { 'content-type': 'application/json' });
  else response.writeHead(200, { 'content-type': 'application/json' });
  const reply: Reply = { alpnProtocol, httpVersion: request.httpVersion };
  response.end(JSON.stringify(reply));
}

interface SessionContext { cleanup: () => void; server: Http2SecureServer; }

function onSession(ctx: SessionContext, session: ClientHttp2Session, next?: () => void) {
  const headers = {
    ':path': '/',
    ':method': 'GET',
    ':scheme': 'https',
    ':authority': `localhost:${(ctx.server.address() as AddressInfo).port}`
  };

  const request = session.request(headers);
  request.on('response', common.mustCall((headers: IncomingHttpHeaders & IncomingHttpStatusHeader) => {
    strictEqual(headers[':status'], 200);
    strictEqual(headers['content-type'], 'application/json');
  }));
  request.setEncoding('utf8');
  let raw = '';
  request.on('data', (chunk: string) => { raw += chunk; });
  request.on('end', common.mustCall(() => {
    const { alpnProtocol, httpVersion } = JSON.parse<Reply>(raw);
    strictEqual(alpnProtocol, 'h2');
    strictEqual(httpVersion, '2.0');

    session.close();
    ctx.cleanup();

    if (typeof next === 'function') {
      next();
    }
  }));
  request.end();
}

// HTTP/2 & HTTP/1.1 server
{
  const server = createSecureServer(
    { cert, key, allowHTTP1: true },
    common.mustCall(onRequest, 2)
  );

  server.listen(0);

  server.on('listening', common.mustCall(() => {
    const { port } = server.address() as import("native:net").AddressInfo;
    const origin = `https://localhost:${port}`;

    const cleanup = countdown(2, () => server.close());

    // HTTP/2 client
    connect(
      origin,
      clientOptions,
      common.mustCall((session: ClientHttp2Session) => onSession({ cleanup, server }, session))
    );

    // HTTP/1.1 client
    get(
      Object.assign(parse(origin), clientOptions),
      common.mustCall((response: IncomingMessage) => {
        strictEqual(response.statusCode, 200);
        strictEqual(response.statusMessage, 'OK');
        strictEqual(response.headers['content-type'], 'application/json');

        response.setEncoding('utf8');
        let raw = '';
        response.on('data', (chunk: string) => { raw += chunk; });
        response.on('end', common.mustCall(() => {
          const { alpnProtocol, httpVersion } = JSON.parse<Reply>(raw);
          strictEqual(alpnProtocol, false);
          strictEqual(httpVersion, '1.1');

          cleanup();
        }));
      })
    );
  }));
}

// HTTP/2-only server
{
  const server = createSecureServer(
    { cert, key },
    common.mustCall(onRequest)
  );

  server.once('unknownProtocol', common.mustCall((socket: Socket) => {
    strictEqual(socket instanceof Duplex, true);
    socket.destroy();
  }));

  server.listen(0);

  server.on('listening', common.mustCall(() => {
    const { port } = server.address() as import("native:net").AddressInfo;
    const origin = `https://localhost:${port}`;

    const cleanup = countdown(4, () => server.close());

    // HTTP/2 client
    connect(
      origin,
      clientOptions,
      common.mustCall(function(session: ClientHttp2Session) {
        onSession({ cleanup, server },
                  session,
                  common.mustCall(testNoTls));
      })
    );

    function testNoTls() {
      // HTTP/1.1 client
      get(Object.assign(parse(origin), clientOptions), common.mustNotCall())
        .on('error', common.mustCall(cleanup))
        .on('error', common.mustCall(testWrongALPN))
        .end();
    }

    function testWrongALPN() {
      // Incompatible ALPN TLS client
      tls(Object.assign({ port, ALPNProtocols: ['fake'] }, clientOptions))
        .on('error', common.mustCall((err) => {
          const allowedErrors = ['ECONNRESET', 'ERR_SSL_TLSV1_ALERT_NO_APPLICATION_PROTOCOL'];
          ok(allowedErrors.includes(err.code!), `'${err.code}' was not one of ${allowedErrors}.`);
          cleanup();
          testNoALPN();
        }));
    }

    function testNoALPN() {
      // TLS client does not send an ALPN extension
      let text = '';
      tls(Object.assign({ port }, clientOptions))
        .setEncoding('utf8')
        .on('data', (chunk: string) => text += chunk)
        .on('end', common.mustCall(() => {
          ok(/Missing ALPN Protocol, expected `h2` to be available/.test(text));
          cleanup();
        }));
    }
  }));
}
