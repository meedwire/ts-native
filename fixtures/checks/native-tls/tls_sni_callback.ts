// native:tls: Node's SNICallback. A client's servername pauses the server's
// handshake until the callback answers (err, context), even later: a context
// gives its certificate, none keeps the default, an error ends the connection
// (the server's 'tlsClientError'; the client sees the TCP close). Without a
// servername the callback is not called. A server with no certificate still
// reads the ClientHello, as OpenSSL does: bytes that are no TLS record are
// "wrong version number"; a real ClientHello is "no suitable signature
// algorithm" and the client gets a handshake_failure alert. Compared with Node.
import tls from "native:tls";
import type { SecureContext, TLSSocket } from "native:tls";
import net from "native:net";
import type { AddressInfo, Socket } from "native:net";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import { setTimeout } from "native:timers";
import "native:string";
import { agent1Cert, agent1Key, agent2Cert, agent2Key } from "./tls_keys.ts";

function errorText(error: Error): string {
  const code = "code" in error ? String(error.code) : "undefined";
  const at = error.message.indexOf("SSL routines:");
  if (at < 0) return code + " | " + error.message;
  const end = error.message.indexOf(":", error.message.indexOf(":", at + 13) + 1);
  return code + " | " + (end < 0 ? error.message.slice(at) : error.message.slice(at, end));
}

function lateContext(next: () => void): void {
  const server = tls.createServer({
    SNICallback: (name: string, done: (error: Error | null, context?: SecureContext) => void): void => {
      console.log("late: SNICallback " + name);
      setTimeout((): void => { done(null, tls.createSecureContext({ key: agent1Key, cert: agent1Cert })); }, 50);
    },
  }, (socket: TLSSocket): void => {
    console.log("late: secureConnection servername=" + socket.servername);
    socket.end("hi");
  });
  server.listen(0, "127.0.0.1", (): void => {
    const client = tls.connect({ port: (server.address() as AddressInfo).port, host: "127.0.0.1", rejectUnauthorized: false, servername: "b.example" }, (): void => {
      console.log("late: secureConnect subject=" + client.getPeerCertificate().subject.CN);
    });
    client.on("data", (chunk: Buffer): void => { console.log("late: data " + chunk.toString()); });
    client.on("close", (): void => { server.close(next); });
  });
}

function failing(next: () => void): void {
  const server = tls.createServer({
    SNICallback: (name: string, done: (error: Error | null, context?: SecureContext) => void): void => { done(new Error("no context for " + name)); },
  });
  server.on("tlsClientError", (error: Error): void => { console.log("failing: tlsClientError " + error.message); });
  server.listen(0, "127.0.0.1", (): void => {
    const client = tls.connect({ port: (server.address() as AddressInfo).port, host: "127.0.0.1", rejectUnauthorized: false, servername: "c.example" });
    client.on("error", (error: Error): void => {
      console.log("failing: client " + errorText(error));
      server.close(next);
    });
  });
}

function defaultContext(next: () => void): void {
  const server = tls.createServer({
    key: agent2Key, cert: agent2Cert,
    SNICallback: (name: string, done: (error: Error | null, context?: SecureContext) => void): void => {
      console.log("default: SNICallback " + name);
      done(null, undefined);
    },
  }, (socket: TLSSocket): void => { socket.end(); });
  server.listen(0, "127.0.0.1", (): void => {
    const client = tls.connect({ port: (server.address() as AddressInfo).port, host: "127.0.0.1", rejectUnauthorized: false, servername: "d.example" }, (): void => {
      console.log("default: secureConnect subject=" + client.getPeerCertificate().subject.CN);
    });
    client.resume();
    client.on("close", (): void => { server.close(next); });
  });
}

function noServername(next: () => void): void {
  const server = tls.createServer({
    key: agent2Key, cert: agent2Cert,
    SNICallback: (): void => { console.log("noServername: SNICallback (unexpected)"); },
  }, (socket: TLSSocket): void => { socket.end(); });
  server.listen(0, "127.0.0.1", (): void => {
    const client = tls.connect({ port: (server.address() as AddressInfo).port, host: "127.0.0.1", rejectUnauthorized: false }, (): void => {
      console.log("noServername: secureConnect");
    });
    client.resume();
    client.on("close", (): void => { server.close(next); });
  });
}

function noCertificate(next: () => void): void {
  const server = net.createServer((raw: Socket): void => {
    const socket = new tls.TLSSocket(raw, { isServer: true });
    socket.on("error", (error: Error): void => { console.log("noCertificate: server " + errorText(error)); });
    socket.on("close", (): void => { server.close(); });
  });
  server.listen(0, "127.0.0.1", (): void => {
    const client = tls.connect({ port: (server.address() as AddressInfo).port, host: "127.0.0.1", rejectUnauthorized: false, servername: "a.example" });
    client.on("error", (error: Error): void => { console.log("noCertificate: client " + errorText(error)); });
    client.on("close", (): void => { setTimeout(next, 20); });
  });
}

function garbage(next: () => void): void {
  const server = net.createServer((raw: Socket): void => {
    const socket = new tls.TLSSocket(raw, { isServer: true });
    socket.on("error", (error: Error): void => { console.log("garbage: server " + errorText(error)); });
    socket.on("close", (): void => { server.close(next); });
  });
  server.listen(0, "127.0.0.1", (): void => {
    const raw = net.connect((server.address() as AddressInfo).port, "127.0.0.1", (): void => { raw.write(Buffer.alloc(1024, 42)); });
    raw.on("error", (): void => {});
    raw.resume();
  });
}

lateContext((): void => {
  failing((): void => {
    defaultContext((): void => {
      noServername((): void => {
        noCertificate((): void => {
          garbage((): void => {});
        });
      });
    });
  });
});
