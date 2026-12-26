// net over AF_UNIX (Node's pipes): listen(path) and address() as the path,
// connect(path) and { path }, no addresses on either end, ENOENT when nothing
// listens, EADDRINUSE when the file exists, and the file removed on close.
// Compared with Node.
import net from "native:net";
import fs from "native:fs";
import process from "native:process";
import { console } from "native:console";
import type { Socket } from "native:net";
import "native:string";

const pipe = "/tmp/ntsc-pipe-" + process.pid + ".sock";
fs.rmSync(pipe, { force: true });

function shown(text: string): string {
  return text.split(pipe).join("<pipe>");
}

const server = net.createServer((socket: Socket) => {
  console.log("server side: " + socket.remoteAddress + " " + socket.remotePort + " " + socket.localAddress);
  socket.on("data", (chunk) => { socket.end("echo:" + chunk.toString()); });
});

server.listen(pipe, () => {
  console.log("address: " + shown(String(server.address())));
  console.log("file exists: " + fs.existsSync(pipe));
  const second = net.createServer();
  second.on("error", (error: Error & { code?: string }) => {
    console.log("second listen: " + error.code + " " + shown(error.message));
    const client = net.connect(pipe, () => {
      console.log("client connect: " + client.remoteAddress + " " + client.remotePort);
      client.write("hi");
    });
    let reply = "";
    client.on("data", (chunk) => { reply += chunk.toString(); });
    client.on("end", () => {
      console.log("reply: " + reply);
      const viaOptions = net.connect({ path: pipe });
      viaOptions.on("connect", () => {
        console.log("options connect ok");
        viaOptions.end();
        viaOptions.on("close", () => {
          server.close(() => {
            console.log("after close exists: " + fs.existsSync(pipe));
            const missing = net.connect(pipe + ".missing");
            missing.on("error", (error: Error & { code?: string; syscall?: string; address?: string }) => {
              console.log("missing: " + error.code + " " + error.syscall + " " + shown(String(error.address)) + " | " + shown(error.message));
            });
          });
        });
      });
    });
  });
  second.listen(pipe);
});
