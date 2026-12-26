// native:http2 as Node's http2, over h2c: a request and its response with
// their event order ('response' before the first 'data' when HEADERS and DATA
// arrive together), trailers asked with waitForTrailers, a pushed stream, the
// remote settings and their acknowledgement, a PING round trip, PRIORITY of a
// stream before its HEADERS reaching the session, a stream refused past the
// SETTINGS_MAX_CONCURRENT_STREAMS not yet acknowledged, a GOAWAY with an error
// code ending the client session, and the compat request/response
// ('request' with statusCode, setHeader, end). The server's and the client's
// events are logged apart: between the two sides only the I/O orders them.
// Compared with Node.
import http2 from "native:http2";
import type { ClientHttp2Session, IncomingHttpHeaders, ServerHttp2Stream } from "native:http2";
import type { AddressInfo } from "native:net";
import { console } from "native:console";
import "native:string";

const serverLog: string[] = [];
const clientLog: string[] = [];

function basic(next: () => void): void {
  const server = http2.createServer();
  server.on("stream", (stream: ServerHttp2Stream, headers): void => {
    serverLog.push("server stream " + headers[":method"] + " " + headers[":path"] + " x-in=" + headers["x-in"]);
    stream.respond({ ":status": 200, "x-out": "yes" }, { waitForTrailers: true });
    stream.on("wantTrailers", (): void => {
      serverLog.push("server wantTrailers");
      stream.sendTrailers({ "x-trailer": "done" });
    });
    stream.end("hello h2");
  });
  server.listen(0, (): void => {
    const client = http2.connect("http://localhost:" + (server.address() as AddressInfo).port);
    const req = client.request({ ":path": "/basic", "x-in": "1" });
    req.on("response", (headers): void => { clientLog.push("client response " + headers[":status"] + " x-out=" + headers["x-out"]); });
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string): void => { clientLog.push("client data"); body += chunk; });
    req.on("trailers", (trailers: IncomingHttpHeaders): void => { clientLog.push("client trailers " + trailers["x-trailer"]); });
    req.on("end", (): void => { clientLog.push("client end " + body); });
    req.on("close", (): void => {
      clientLog.push("client stream close rst=" + req.rstCode);
      client.close((): void => { server.close(next); });
    });
  });
}

function push(next: () => void): void {
  const server = http2.createServer();
  server.on("stream", (stream: ServerHttp2Stream): void => {
    stream.pushStream({ ":path": "/pushed" }, (error, pushed): void => {
      if (error !== null) { serverLog.push("push error " + error.message); return; }
      pushed.respond({ ":status": 200 });
      pushed.end("pushed body");
    });
    stream.respond({ ":status": 200 });
    stream.end("main body");
  });
  server.listen(0, (): void => {
    const client = http2.connect("http://localhost:" + (server.address() as AddressInfo).port);
    let open = 2;
    const done = (): void => {
      open -= 1;
      if (open === 0) client.close((): void => { server.close(next); });
    };
    client.on("stream", (pushed, headers): void => {
      clientLog.push("client push promise " + headers[":path"]);
      pushed.on("push", (responseHeaders): void => { clientLog.push("client push response " + responseHeaders[":status"]); });
      let body = "";
      pushed.setEncoding("utf8");
      pushed.on("data", (chunk: string): void => { body += chunk; });
      pushed.on("end", (): void => { clientLog.push("client pushed body " + body); done(); });
    });
    const req = client.request({ ":path": "/" });
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string): void => { body += chunk; });
    req.on("end", (): void => { clientLog.push("client main body " + body); done(); });
  });
}

function settingsAndPing(next: () => void): void {
  const server = http2.createServer({ settings: { maxConcurrentStreams: 1 } });
  server.on("stream", (stream: ServerHttp2Stream): void => {
    stream.respond({ ":status": 200 });
    stream.end();
  });
  server.on("priority", (id: number, parent: number, weight: number, exclusive: boolean): void => {
    serverLog.push("server session priority id=" + id + " parent=" + parent + " weight=" + weight + " exclusive=" + exclusive);
  });
  server.listen(0, (): void => {
    const client = http2.connect("http://localhost:" + (server.address() as AddressInfo).port);
    client.on("remoteSettings", (settings): void => { clientLog.push("client remoteSettings maxConcurrentStreams=" + settings.maxConcurrentStreams); });
    client.on("localSettings", (settings): void => { clientLog.push("client localSettings ack enablePush=" + settings.enablePush); });
    client.on("connect", (): void => {
      first.priority({ parent: 0, weight: 42, exclusive: false });
      client.ping((error, duration, payload): void => {
        clientLog.push("client ping " + (error === null ? "ack payload=" + payload.length : error.message));
      });
    });
    let closed = 0;
    const done = (): void => {
      closed += 1;
      if (closed === 2) client.close((): void => { server.close(next); });
    };
    const first = client.request({ ":path": "/first" });
    first.on("response", (headers): void => { clientLog.push("first response " + headers[":status"]); });
    first.resume();
    first.on("close", (): void => { clientLog.push("first close rst=" + first.rstCode); done(); });
    const second = client.request({ ":path": "/second" });
    second.on("response", (): void => { clientLog.push("second response (unexpected)"); });
    second.on("error", (error: Error): void => { clientLog.push("second error " + error.message); });
    second.resume();
    second.on("close", (): void => { clientLog.push("second close rst=" + second.rstCode); done(); });
  });
}

function goaway(next: () => void): void {
  const server = http2.createServer();
  server.on("stream", (stream: ServerHttp2Stream): void => {
    const session = stream.session;
    if (session !== undefined) session.goaway(http2.constants.NGHTTP2_PROTOCOL_ERROR);
    stream.respond();
    stream.end("data");
  });
  server.listen(0, (): void => {
    const client: ClientHttp2Session = http2.connect("http://localhost:" + (server.address() as AddressInfo).port);
    client.on("goaway", (code: number): void => { clientLog.push("client goaway " + code); });
    client.on("error", (error: Error): void => { clientLog.push("client session error " + error.message); });
    const req = client.request();
    req.on("error", (error: Error): void => { clientLog.push("goaway stream error " + error.message); });
    req.resume();
    req.on("data", (): void => { clientLog.push("goaway data (unexpected)"); });
    req.on("close", (): void => {
      clientLog.push("goaway stream close");
      server.close();
      next();
    });
  });
}

function compat(next: () => void): void {
  const server = http2.createServer((request, response): void => {
    serverLog.push("compat request " + request.method + " " + request.url + " httpVersion=" + request.httpVersion + " statusCode=" + response.statusCode);
    response.statusCode = 201;
    response.setHeader("x-compat", "1");
    serverLog.push("compat getHeader " + response.getHeader("x-compat") + " headersSent=" + response.headersSent);
    response.end("compat body");
  });
  server.listen(0, (): void => {
    const client = http2.connect("http://localhost:" + (server.address() as AddressInfo).port);
    const req = client.request({ ":path": "/compat" });
    req.on("response", (headers): void => { clientLog.push("compat response " + headers[":status"] + " x-compat=" + headers["x-compat"]); });
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string): void => { body += chunk; });
    req.on("end", (): void => {
      clientLog.push("compat body " + body);
      client.close((): void => { server.close(next); });
    });
  });
}

basic((): void => {
  push((): void => {
    settingsAndPing((): void => {
      goaway((): void => {
        compat((): void => {
          let index = 0;
          while (index < serverLog.length) {
            console.log(serverLog[index]!);
            index += 1;
          }
          index = 0;
          while (index < clientLog.length) {
            console.log(clientLog[index]!);
            index += 1;
          }
        });
      });
    });
  });
});
