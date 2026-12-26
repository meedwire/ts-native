// native:tls: every byte value crosses a TLS connection in both directions, as a
// Buffer, as a "latin1" string, as "hex" and as UTF-8 text. The payload is larger
// than one TLS record, so the cut between records falls inside it. Compared with Node.
import tls from "native:tls";
import type { TLSSocket } from "native:tls";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import { agent1Cert, agent1Key, ca1Cert } from "./tls_keys.ts";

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

const server = tls.createServer({ key: agent1Key, cert: agent1Cert }, (socket: TLSSocket): void => {
  const parts: Buffer[] = [];
  socket.on("data", (chunk: Buffer): void => {
    parts.push(chunk);
  });
  socket.on("end", (): void => {
    const all = Buffer.concat(parts);
    console.log("server bytes=" + all.length + " sum=" + sum(all) + " same=" + all.equals(expected) + " bytesRead=" + socket.bytesRead);
    socket.end(all);
  });
});

server.listen(0, "127.0.0.1", (): void => {
  const address = server.address();
  const port = address !== null && typeof address === "object" ? address.port : 0;
  const socket = tls.connect({ port, host: "127.0.0.1", servername: "agent1", ca: ca1Cert }, (): void => {
    socket.write(pattern(40000));
    socket.write(every.toString("latin1"), "latin1");
    socket.write(every.toString("hex"), "hex");
    socket.end(words);
  });
  const parts: Buffer[] = [];
  socket.on("data", (chunk: Buffer): void => {
    parts.push(chunk);
  });
  socket.on("close", (): void => {
    const all = Buffer.concat(parts);
    console.log("client bytes=" + all.length + " sum=" + sum(all) + " same=" + all.equals(expected));
    console.log("client text=" + all.subarray(all.length - Buffer.byteLength(words)).toString());
    console.log("client bytesWritten=" + socket.bytesWritten + " bytesRead=" + socket.bytesRead);
    server.close();
  });
});
