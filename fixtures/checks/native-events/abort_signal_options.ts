// The `signal` option, as Node's: a stream (Readable) is destroyed with an
// AbortError whose cause is the reason; net.connect and new net.Socket the
// same (one 'abort' listener at once, none when already aborted); a server's
// listen({ signal }) closes on abort and rejects what is no AbortSignal;
// http.request and tls.connect destroy the request/socket with an AbortError.
// Compared with Node.
import net from "native:net";
import type { AddressInfo, Socket } from "native:net";
import http from "native:http";
import type { IncomingMessage, ServerResponse } from "native:http";
import tls from "native:tls";
import { Readable } from "native:stream";
import { getEventListeners } from "native:events";
import { console } from "native:console";
import { setImmediate } from "native:timers";
import "native:string";

const log: string[] = [];

function describe(error: Error): string {
  const code = "code" in error ? String(error.code) : "undefined";
  const cause = "cause" in error ? error.cause : undefined;
  return error.name + " " + code + " " + error.message + (cause instanceof Error ? " cause=" + cause.name : cause !== undefined ? " cause=" + String(cause) : "");
}

function streamCase(next: () => void): void {
  const controller = new AbortController();
  const readable = new Readable({ read(): void {}, signal: controller.signal });
  log.push("stream listeners=" + getEventListeners(controller.signal, "abort").length);
  readable.on("error", (error: Error): void => { log.push("stream error " + describe(error)); });
  readable.on("close", (): void => {
    log.push("stream close destroyed=" + readable.destroyed + " listeners=" + getEventListeners(controller.signal, "abort").length);
    next();
  });
  controller.abort("why");
}

function socketCases(port: number, next: () => void): void {
  const live = new AbortController();
  const socket = net.connect({ port, host: "127.0.0.1", signal: live.signal });
  log.push("connect listeners=" + getEventListeners(live.signal, "abort").length);
  socket.on("error", (error: Error): void => { log.push("connect error " + describe(error)); });
  socket.on("close", (): void => {
    log.push("connect close");
    const aborted = new AbortController();
    aborted.abort();
    const early = new net.Socket({ signal: aborted.signal });
    log.push("constructor listeners=" + getEventListeners(aborted.signal, "abort").length + " destroyed=" + early.destroyed);
    early.on("error", (error: Error): void => { log.push("constructor error " + describe(error)); });
    early.on("close", (): void => {
      log.push("constructor close");
      const later = new AbortController();
      const tick = net.connect({ port, host: "127.0.0.1", signal: later.signal });
      setImmediate((): void => { later.abort(); });
      tick.on("error", (error: Error): void => { log.push("tick error " + describe(error)); });
      tick.on("close", (): void => { log.push("tick close"); next(); });
    });
  });
  live.abort();
}

function listenCases(next: () => void): void {
  try {
    net.createServer().listen({ port: 0, signal: "INVALID_SIGNAL" });
  } catch (error) {
    if (error instanceof Error) log.push("listen invalid " + describe(error));
  }
  const controller = new AbortController();
  const server = net.createServer();
  server.on("close", (): void => {
    log.push("listen closed by abort");
    const aborted = new AbortController();
    aborted.abort();
    const early = net.createServer();
    early.on("close", (): void => { log.push("listen pre-aborted closed"); next(); });
    early.listen({ port: 0, signal: aborted.signal });
  });
  server.listen({ port: 0, signal: controller.signal }, (): void => {
    log.push("listening");
    controller.abort();
  });
}

function requestCase(next: () => void): void {
  const server = http.createServer((request: IncomingMessage, response: ServerResponse): void => {
    response.writeHead(200);
    response.write("partial");
  });
  server.listen(0, "127.0.0.1", (): void => {
    const controller = new AbortController();
    const request = http.request({ port: (server.address() as AddressInfo).port, host: "127.0.0.1", signal: controller.signal });
    log.push("request listeners=" + getEventListeners(controller.signal, "abort").length);
    request.on("error", (error: Error): void => { log.push("request error " + describe(error)); });
    request.on("close", (): void => {
      log.push("request close destroyed=" + request.destroyed);
      server.close(next);
      server.closeAllConnections();
    });
    request.on("response", (response: IncomingMessage): void => {
      log.push("response " + response.statusCode);
      response.on("error", (): void => {});
      controller.abort();
    });
    request.end();
  });
}

function tlsCase(port: number, next: () => void): void {
  const controller = new AbortController();
  const socket = tls.connect({ port, host: "127.0.0.1", rejectUnauthorized: false, signal: controller.signal });
  log.push("tls listeners=" + getEventListeners(controller.signal, "abort").length);
  socket.on("error", (error: Error): void => { log.push("tls error " + describe(error)); });
  socket.on("close", (): void => { log.push("tls close"); next(); });
  controller.abort();
}

const sink = net.createServer((socket: Socket): void => {
  socket.on("error", (): void => {});
  socket.resume();
});
sink.listen(0, "127.0.0.1", (): void => {
  const port = (sink.address() as AddressInfo).port;
  streamCase((): void => {
    socketCases(port, (): void => {
      listenCases((): void => {
        requestCase((): void => {
          tlsCase(port, (): void => {
            sink.close();
            let index = 0;
            while (index < log.length) {
              console.log(log[index]!);
              index += 1;
            }
          });
        });
      });
    });
  });
});
