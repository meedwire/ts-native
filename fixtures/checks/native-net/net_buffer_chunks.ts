// native:net data as Node delivers it: Buffers by default, strings after
// setEncoding (a UTF-8 character split across two writes stays whole), writes of
// a Uint8Array and of a string in another encoding. Checked against Node.
import { console } from "native:console";
import net from "native:net";
import { Buffer } from "native:buffer";
import type { AddressInfo, Socket } from "native:net";
import "native:string";
import { setTimeout } from "native:timers";

const server = net.createServer({ allowHalfOpen: true }, (socket: Socket): void => {
  const chunks: Buffer[] = [];
  socket.on("data", (chunk: Buffer): void => {
    chunks.push(chunk);
  });
  socket.on("end", (): void => {
    const all = Buffer.concat(chunks);
    console.log("server got " + all.length + " bytes, isBuffer " + Buffer.isBuffer(chunks[0]) + " hex " + all.toString("hex"));
    // "é!" in two writes, the character split between them.
    socket.write(Buffer.from([0xc3]), (): void => {
      setTimeout(() => {
        socket.end(Buffer.from([0xa9, 0x21]));
      }, 20);
    });
  });
  socket.on("close", (): void => {
    server.close();
  });
});
server.listen(0, "127.0.0.1", (): void => {
  const port = (server.address() as AddressInfo).port;
  const client = net.connect(port, "127.0.0.1", (): void => {
    client.write(new Uint8Array([1, 2, 3]));
    client.write("ff00", "hex");
    client.end("é");
  });
  client.setEncoding("utf8");
  client.on("error", (error: Error): void => {
    console.log("client error " + error.message);
  });
  const texts: string[] = [];
  client.on("data", (chunk: string): void => {
    texts.push(chunk);
  });
  client.on("end", (): void => {
    console.log("client texts " + texts.length + " [" + texts.join("|") + "] " + typeof texts[0]);
  });
});
