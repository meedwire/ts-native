// native:http2: every byte value crosses a stream in both directions, as a Buffer,
// as "latin1" and "hex" strings and as UTF-8 text, in a body larger than one DATA
// frame. Compared with Node.
import http2 from "native:http2";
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
const expected = Buffer.concat([pattern(40000), every, every, Buffer.from(words)]);

const server = http2.createServer();
server.on("stream", (stream): void => {
  const parts: Buffer[] = [];
  stream.on("data", (chunk: Buffer): void => {
    parts.push(chunk);
  });
  stream.on("end", (): void => {
    const all = Buffer.concat(parts);
    console.log("server bytes=" + all.length + " sum=" + sum(all) + " same=" + all.equals(expected));
    stream.respond({ ":status": 200, "x-size": String(all.length) });
    stream.end(all);
  });
});

server.listen(0, "127.0.0.1", (): void => {
  const address = server.address();
  const port = address !== null && typeof address === "object" ? address.port : 0;
  const session = http2.connect("http://127.0.0.1:" + port);
  const request = session.request({ ":path": "/", ":method": "POST" });
  const parts: Buffer[] = [];
  request.on("response", (headers): void => {
    console.log("client status=" + headers[":status"] + " size=" + headers["x-size"]);
  });
  request.on("data", (chunk: Buffer): void => {
    parts.push(chunk);
  });
  request.on("end", (): void => {
    const all = Buffer.concat(parts);
    console.log("client bytes=" + all.length + " sum=" + sum(all) + " same=" + all.equals(expected));
    console.log("client text=" + all.subarray(all.length - Buffer.byteLength(words)).toString());
    session.close();
    server.close();
  });
  request.write(pattern(40000));
  request.write(every.toString("latin1"), "latin1");
  request.write(every.toString("hex"), "hex");
  request.end(words);
});
