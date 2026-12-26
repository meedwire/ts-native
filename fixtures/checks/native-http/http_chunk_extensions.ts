// native:http: chunk extensions as Node's llhttp reads them, strict: only `;`
// starts them after the size, a name is a token (or none before `=`), a value
// a token or a quoted string with `\` escapes, the CR ends the line; anything
// else is HPE_STRICT (or HPE_CR_EXPECTED for a bare LF). The names and values
// of one chunk's extensions (quotes included) are at most 16 KiB (Node's
// kMaxChunkExtensionsSize): past it the server answers 413 Payload Too Large,
// also when the extension arrives in pieces. Compared with Node.
import http from "native:http";
import type { IncomingMessage, ServerResponse } from "native:http";
import net from "native:net";
import type { AddressInfo, Socket } from "native:net";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import { JSON } from "native:json";
import "native:string";

const extensions = [
  "2 ;a", "2\t;a", "2;a=b", "2;a=\"q\"", "2;a=b c", "2;a;b", "2; a", "2;a =b", "2;a= b", "2;=b", "2;a=",
  "2;a=\"x y\"", "2;a=\"x\\\"y\"", "2;a=b;c=\"d\"", "2;a=\"unterminated", "2;a=b ", "2;a ", "2;", "2;a=b;",
  "2;a@b", "2;a=b@c", "2;a=\"b\"c", "2;a=\"b\" ", "2  ", "2 ", "2;a=\"x\ty\"", "2;a=\"x\u0001y\"",
  "2;a\n", "2;a=b\n", "2;a=\"b\"\n", "2;\n", "2\n", "2;a=\"x\\\u0001\"", "2;a=\"x\\y\"", "2;a=\"x\u007fy\"",
  "2;" + "a".repeat(16384), "2;" + "a".repeat(16385), "2;" + "a".repeat(8192) + "=" + "b".repeat(8192),
  "2;" + "a".repeat(8192) + "=" + "b".repeat(8193), "2;" + "a".repeat(8000) + ";" + "b".repeat(8384),
  "2;" + "a".repeat(8192) + "=\"" + "b".repeat(8190) + "\"", "2;" + "a".repeat(8192) + "=\"" + "b".repeat(8191) + "\"",
];

function label(extension: string): string {
  const shown = extension.length > 24 ? extension.slice(0, 12) + "...(" + extension.length + ")" : extension;
  return shown.replaceAll("\n", "\\n").replaceAll("\t", "\\t").replaceAll("\u0001", "\\x01").replaceAll("\u007f", "\\x7f");
}

const errors: string[] = [];
const server = http.createServer((request: IncomingMessage, response: ServerResponse): void => {
  request.on("end", (): void => { response.end("ok"); });
  request.resume();
});
server.on("clientError", (error: Error & { code?: string; reason?: string }, socket: Socket): void => {
  errors.push(error.code + " " + error.reason);
  socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
});

function send(port: number, index: number, done: () => void): void {
  if (index === extensions.length) {
    done();
    return;
  }
  const socket = net.connect(port, "127.0.0.1");
  let data = "";
  socket.on("data", (chunk: Buffer): void => { data += chunk.toString(); });
  socket.on("close", (): void => {
    const line = data.slice(0, data.indexOf("\r\n"));
    console.log(label(extensions[index]!) + " => " + line + (errors.length > 0 ? " | " + errors.join(",") : ""));
    errors.length = 0;
    send(port, index + 1, done);
  });
  socket.end("POST / HTTP/1.1\r\nHost: x\r\nConnection: close\r\nTransfer-Encoding: chunked\r\n\r\n" + extensions[index]! + "\r\nAA\r\n0\r\n\r\n");
}

/** The default 413 (no clientError listener), with the extension in two writes. */
function pieces(done: () => void): void {
  const plain = http.createServer((request: IncomingMessage, response: ServerResponse): void => {
    request.on("end", (): void => { response.end("ok"); });
    request.resume();
  });
  plain.listen(0, "127.0.0.1", (): void => {
    const socket = net.connect((plain.address() as AddressInfo).port, "127.0.0.1");
    let data = "";
    socket.on("data", (chunk: Buffer): void => { data += chunk.toString(); });
    socket.on("end", (): void => {
      console.log("pieces => " + JSON.stringify(data));
      plain.close(done);
    });
    socket.write("GET / HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\n\r\n2;");
    socket.write("A".repeat(8500));
    socket.write("A".repeat(8500) + "\r\nAA\r\n0\r\n\r\n");
  });
}

server.listen(0, "127.0.0.1", (): void => {
  send((server.address() as AddressInfo).port, 0, (): void => {
    server.close((): void => { pieces((): void => {}); });
  });
});
