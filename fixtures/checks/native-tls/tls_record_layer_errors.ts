// native:tls: peers that do not speak TLS fail as with Node's OpenSSL, whose
// record layer checks a header in this order: a length past its read buffer
// (packet length too long), then before a version is negotiated a major
// version other than 3 (an HTTP reply or request is named "http request") and
// a plaintext over 2^14 (data length too long), then the content type
// (unexpected message). A fatal alert is OpenSSL's reason for it ("SSL alert
// number N"); close_notify and undefined alerts raise nothing (the TCP close
// does). Client side: a net server answers the ClientHello with each payload
// and ends. Server side: a net client sends an HTTP request, then an alert,
// to a TLS server ('tlsClientError'). Compared with Node: code, library,
// reason, and the "SSL routines:<function>:<reason>" part of the message.
import tls from "native:tls";
import type { TLSSocket } from "native:tls";
import net from "native:net";
import type { AddressInfo, Socket } from "native:net";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import "native:string";
import { agent1Cert, agent1Key } from "./tls_keys.ts";

interface OpenSslError extends Error {
  code?: string;
  library?: string;
  reason?: string;
}

const payloads: { name: string; bytes: Buffer }[] = [
  { name: "junk", bytes: Buffer.from("I was waiting for you, hello!") },
  { name: "http reply", bytes: Buffer.from("GET / HTTP/1.1\r\n\r\n") },
  { name: "connect", bytes: Buffer.from("CONNECT x HTTP/1.1\r\n\r\n") },
  { name: "version 2", bytes: Buffer.from([0x16, 0x02, 0x00, 0x00, 0x05, 1, 2, 3, 4, 5]) },
  { name: "length 16385", bytes: Buffer.from([0x16, 0x03, 0x03, 0x40, 0x01]) },
  { name: "length 16711", bytes: Buffer.from([0x16, 0x03, 0x03, 0x41, 0x47]) },
  { name: "length 16712", bytes: Buffer.from([0x16, 0x03, 0x03, 0x41, 0x48]) },
  { name: "type 0x30", bytes: Buffer.from([0x30, 0x03, 0x03, 0x00, 0x05, 1, 2, 3, 4, 5]) },
  { name: "application data", bytes: Buffer.from([0x17, 0x03, 0x03, 0x00, 0x05, 1, 2, 3, 4, 5]) },
  { name: "alert 40", bytes: Buffer.from([0x15, 0x03, 0x03, 0x00, 0x02, 2, 40]) },
  { name: "alert 48", bytes: Buffer.from([0x15, 0x03, 0x03, 0x00, 0x02, 2, 48]) },
  { name: "alert 120", bytes: Buffer.from([0x15, 0x03, 0x03, 0x00, 0x02, 2, 120]) },
  { name: "alert of 3 bytes", bytes: Buffer.from([0x15, 0x03, 0x03, 0x00, 0x03, 2, 40, 1]) },
  { name: "close_notify", bytes: Buffer.from([0x15, 0x03, 0x03, 0x00, 0x02, 1, 0]) },
  { name: "alert 121", bytes: Buffer.from([0x15, 0x03, 0x03, 0x00, 0x02, 2, 121]) },
];

/** "SSL routines:<function>:<reason>" of the message (Node's also has a thread id and a source line). */
function routine(message: string): string {
  const at = message.indexOf("SSL routines:");
  if (at < 0) return message;
  const end = message.indexOf(":", message.indexOf(":", at + 13) + 1);
  return end < 0 ? message.slice(at) : message.slice(at, end);
}

function describe(error: OpenSslError): string {
  return error.code + " | " + error.library + " | " + error.reason + " | " + routine(error.message);
}

function client(index: number, done: () => void): void {
  if (index === payloads.length) {
    done();
    return;
  }
  const payload = payloads[index]!;
  const server = net.createServer((socket: Socket): void => {
    socket.once("data", (): void => { socket.end(payload.bytes); });
    socket.on("error", (): void => {});
  });
  server.listen(0, "127.0.0.1", (): void => {
    const connection = tls.connect({ port: (server.address() as AddressInfo).port, host: "127.0.0.1", rejectUnauthorized: false });
    connection.on("error", (error: OpenSslError): void => {
      console.log("client " + payload.name + ": " + describe(error));
      connection.destroy();
      server.close((): void => { client(index + 1, done); });
    });
  });
}

function toTlsServer(label: string, bytes: Buffer, next: () => void): void {
  const server = tls.createServer({ key: agent1Key, cert: agent1Cert }, (): void => {
    console.log("server: secureConnection (unexpected)");
  });
  server.on("tlsClientError", (error: OpenSslError, socket: TLSSocket): void => {
    console.log("server " + label + ": " + describe(error) + " | " + (socket instanceof tls.TLSSocket));
    server.close(next);
  });
  server.listen(0, "127.0.0.1", (): void => {
    const raw = net.connect((server.address() as AddressInfo).port, "127.0.0.1", (): void => {
      raw.write(bytes);
    });
    raw.on("error", (): void => {});
    raw.resume();
  });
}

client(0, (): void => {
  toTlsServer("http request", Buffer.from("GET / HTTP/1.1\r\nHost: x\r\n\r\n"), (): void => {
    toTlsServer("alert 48", Buffer.from([0x15, 0x03, 0x03, 0x00, 0x02, 2, 48]), (): void => {});
  });
});
