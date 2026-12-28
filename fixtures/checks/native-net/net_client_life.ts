// The life of a client socket as an app that talks to a printer uses it: a refused port, a name that does not exist, a time limit, a
// large write that waits for 'drain', end() with the answer still to come, and destroy() in the middle. Compared with Node.
//
// Without arguments the other end is a server of this program. `net_client_life <host> <port>` is for a real machine: it connects there
// (a printer on 9100, or an address with nobody), writes, ends and tells what happened. scripts/windows/net-prove.ts runs both on a PC.
import net from "native:net";
import type { Socket } from "native:net";
import process from "native:process";
import { console } from "native:console";
import "native:string";

const BLOCK = "0123456789abcdef".repeat(4096);
const BLOCKS = 64;

function codeOf(error: Error): string {
  return "code" in error ? String(error.code) : "?";
}

/** Everything a connection told, in order; `done` runs after its 'close'. */
function follow(label: string, socket: Socket, done: () => void): void {
  socket.on("connect", (): void => { console.log(label + " connect"); });
  socket.on("timeout", (): void => {
    console.log(label + " timeout");
    socket.destroy();
  });
  socket.on("error", (error: Error): void => { console.log(label + " error " + codeOf(error)); });
  socket.on("end", (): void => { console.log(label + " end"); });
  socket.on("close", (hadError: boolean): void => {
    console.log(label + " close " + hadError);
    done();
  });
}

/** Writes BLOCKS blocks, one 'drain' after another when the socket asks to wait, and ends. */
function send(label: string, socket: Socket): void {
  let left = BLOCKS;
  let waits = 0;
  const more = (): void => {
    while (left > 0) {
      left -= 1;
      if (!socket.write(BLOCK) && left > 0) {
        waits += 1;
        socket.once("drain", more);
        return;
      }
    }
    console.log(label + " waited " + (waits > 0) + " written " + socket.bytesWritten);
    socket.end();
  };
  more();
}

function real(host: string, port: number): void {
  const socket = net.connect({ host, port });
  socket.setTimeout(30000);
  follow("real", socket, (): void => {});
  socket.on("connect", (): void => {
    socket.end("ts-native: native:net\r\n\r\n\r\n");
    // A printer says nothing back: the answer is not waited for.
    socket.resume();
  });
}

function refused(port: number, next: () => void): void {
  follow("refused", net.connect(port, "127.0.0.1"), next);
}

function missing(next: () => void): void {
  follow("missing", net.connect(9100, "nonexistent.invalid"), next);
}

function limited(port: number, next: () => void): void {
  const socket = net.connect(port, "127.0.0.1");
  socket.setTimeout(100);
  follow("limited", socket, next);
}

function large(port: number, next: () => void): void {
  const socket = net.connect(port, "127.0.0.1");
  let answer = "";
  socket.setEncoding("utf8");
  socket.on("data", (text: string): void => { answer += text; });
  socket.on("connect", (): void => { send("large", socket); });
  follow("large", socket, (): void => {
    console.log("large answer " + answer);
    next();
  });
}

function destroyed(port: number, next: () => void): void {
  const socket = net.connect(port, "127.0.0.1");
  socket.on("connect", (): void => {
    socket.write("half");
    socket.destroy();
    console.log("destroyed now " + socket.destroyed);
  });
  follow("destroyed", socket, next);
}

function local(): void {
  // Answers with how much came, after the other end said it was all; says nothing before.
  const server = net.createServer({ allowHalfOpen: true }, (socket: Socket): void => {
    let received = 0;
    socket.on("data", (chunk: Uint8Array): void => { received += chunk.length; });
    socket.on("end", (): void => { socket.end("received " + received); });
    socket.on("error", (): void => {});
  });
  server.listen(0, "127.0.0.1", (): void => {
    const address = server.address();
    if (typeof address !== "object" || address === null) return;
    const port = address.port;
    limited(port, (): void => {
      large(port, (): void => {
        destroyed(port, (): void => {
          server.close((): void => {
            refused(port, (): void => { missing((): void => { console.log("done"); }); });
          });
        });
      });
    });
  });
}

const host = process.argv[2];
if (host === undefined) local();
else real(host, Number(process.argv[3] ?? "9100"));
