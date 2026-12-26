// native:http: every byte value crosses a chunked request and a chunked response,
// as a Buffer, as "latin1" and "base64" strings and as UTF-8 text; then a body with
// Content-Length counted in bytes, and a header with letters above 0x7f. Compared with Node.
import http from "native:http";
import { Buffer } from "native:buffer";
import { console } from "native:console";

function pattern(size: number): Buffer {
  const out = Buffer.alloc(size);
  for (let index = 0; index < size; index += 1) out[index] = (index * 7 + (index >> 8)) & 255;
  return out;
}

function sum(bytes: Buffer): number {
  let total = 0;
  for (let index = 0; index < bytes.length; index += 1) total = (total * 31 + (bytes[index] ?? 0)) % 1000003;
  return total;
}

const words = "ação €5 🙂";
const every = pattern(256);
const expected = Buffer.concat([pattern(70000), every, every, Buffer.from(words)]);

const server = http.createServer((request, response): void => {
  const parts: Buffer[] = [];
  request.on("data", (chunk: Buffer): void => {
    parts.push(chunk);
  });
  request.on("end", (): void => {
    const all = Buffer.concat(parts);
    console.log("server " + request.url + " bytes=" + all.length + " sum=" + sum(all) + " te=" + request.headers["transfer-encoding"] + " length=" + request.headers["content-length"]);
    if (request.url === "/chunked") {
      console.log("server same=" + all.equals(expected));
      response.setHeader("x-name", "ação");
      response.write(all.subarray(0, 100));
      response.write(all.subarray(100, 356).toString("latin1"), "latin1");
      response.write(all.subarray(356, 1000).toString("base64"), "base64");
      response.end(all.subarray(1000));
      return;
    }
    response.setHeader("content-length", Buffer.byteLength(words));
    response.end(words);
  });
});

function send(port: number, path: string, headers: Record<string, string | number>, write: (request: http.ClientRequest) => void, next: () => void): void {
  const request = http.request({ port, host: "127.0.0.1", method: "POST", path, headers, agent: false }, (response): void => {
    const parts: Buffer[] = [];
    response.on("data", (chunk: Buffer): void => {
      parts.push(chunk);
    });
    response.on("end", (): void => {
      const all = Buffer.concat(parts);
      const name = response.headers["x-name"];
      console.log("client " + path + " bytes=" + all.length + " sum=" + sum(all) + " same=" + all.equals(expected) + " length=" + response.headers["content-length"]);
      console.log("client tail=" + all.subarray(all.length - Buffer.byteLength(words)).toString());
      if (typeof name === "string") console.log("client name=" + Buffer.from(name, "latin1").toString("hex"));
      next();
    });
  });
  write(request);
}

server.listen(0, "127.0.0.1", (): void => {
  const address = server.address();
  const port = address !== null && typeof address === "object" ? address.port : 0;
  send(port, "/chunked", {}, (request): void => {
    request.write(pattern(70000));
    request.write(every.toString("latin1"), "latin1");
    request.write(every.toString("base64"), "base64");
    request.end(words);
  }, (): void => {
    send(port, "/length", { "content-length": Buffer.byteLength(words) }, (request): void => {
      request.end(words);
    }, (): void => {
      server.close();
    });
  });
});
