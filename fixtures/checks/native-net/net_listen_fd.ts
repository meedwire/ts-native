// server.listen({ fd }) as in Node: the descriptor wins over port and path, and one that is not a socket
// (a file, a number that is not open, a fraction) fails asynchronously in 'error' with EINVAL instead of
// listening somewhere else; a negative fd is an invalid option. 'listening' must never fire.
// Compared with Node.
import net from "native:net";
import { console } from "native:console";
import type { ErrnoException, ListenOptions } from "native:net";
import fs from "native:fs";
import "native:string";

function tryFd(label: string, options: ListenOptions, next: () => void): void {
  const server = net.createServer();
  server.on("listening", (): void => {
    console.log(label + " listening (unexpected)");
    server.close();
    next();
  });
  server.on("error", (error: ErrnoException): void => {
    console.log(label + " error " + String(error.code) + " " + String(error.syscall) + " " + error.message + " " + server.listening);
    next();
  });
  server.listen(options);
}

const file = fs.openSync("/dev/null", "r");
tryFd("file", { fd: file }, (): void => {
  tryFd("not open", { fd: 1234567 }, (): void => {
    tryFd("fraction", { fd: 1.5 }, (): void => {
      tryFd("fd beats port", { fd: file, port: 0, host: "127.0.0.1" }, (): void => {
        tryFd("fd beats path", { fd: file, path: "/tmp/ntsc-listen-fd-never.sock" }, (): void => {
          try {
            net.createServer().listen({ fd: -1 });
          } catch (error) {
            console.log("negative " + (error instanceof Error && "code" in error ? String(error.code) : "?"));
          }
          fs.closeSync(file);
          console.log("NET_LISTEN_FD_DONE");
        });
      });
    });
  });
});
