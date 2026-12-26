// net.Socket is a Duplex stream, as in Node: readyState through the
// connection, write callbacks before 'ready', pipe from a socket into a
// Writable, pause/resume, allowHalfOpen, idle setTimeout, write after the
// other side's FIN (EPIPE), a refused connection and destroy(error). The output
// is compared with Node.
import { console } from "native:console";
import net from "native:net";
import type { AddressInfo, Socket } from "native:net";
import { Writable } from "native:stream";
import type { StreamCallback } from "native:stream";
import type { Buffer, BufferEncoding } from "native:buffer";
import "native:string";
import process from "native:process";

function step1(next: () => void): void {
  // Event order and readyState on each side (the two sides are logged apart:
  // how their events interleave depends on the kernel's delivery order).
  const srv: string[] = [];
  const cli: string[] = [];
  let pending = 2;
  const done = (): void => {
    pending -= 1;
    if (pending > 0) return;
    console.log("1 server " + srv.join(" | "));
    console.log("1 client " + cli.join(" | "));
    next();
  };
  const server = net.createServer((socket: Socket): void => {
    srv.push("conn " + socket.readyState);
    socket.on("data", (data: Buffer): void => {
      srv.push("data " + data.toString());
    });
    socket.on("end", (): void => {
      srv.push("end " + socket.readyState);
    });
    socket.on("finish", (): void => {
      srv.push("finish");
    });
    socket.on("close", (hadError: boolean): void => {
      srv.push("close " + hadError + " " + socket.readyState);
      server.close();
    });
  });
  server.on("close", (): void => {
    srv.push("server close");
    done();
  });
  server.listen(0, (): void => {
    const fresh = new net.Socket();
    cli.push("fresh " + fresh.readyState + " " + fresh.pending + " " + fresh.connecting);
    const client = net.connect((server.address() as AddressInfo).port);
    cli.push("connect() " + client.readyState + " " + client.pending + " " + client.connecting);
    client.on("connect", (): void => {
      cli.push("connect " + client.readyState);
    });
    client.on("ready", (): void => {
      cli.push("ready");
    });
    client.write("hi", (): void => {
      cli.push("write cb");
    });
    client.end("!", (): void => {
      cli.push("end cb");
    });
    client.on("finish", (): void => {
      cli.push("finish " + client.readyState);
    });
    client.on("end", (): void => {
      cli.push("end");
    });
    client.on("close", (hadError: boolean): void => {
      cli.push("close " + hadError + " " + client.readyState + " written=" + client.bytesWritten + " read=" + client.bytesRead);
      done();
    });
  });
}

function step2(next: () => void): void {
  // A socket piped into a Writable; the server pauses, then resumes.
  const server = net.createServer((socket: Socket): void => {
    socket.pause();
    const parts: string[] = [];
    const sink = new Writable({
      write(chunk: Buffer, _encoding: BufferEncoding, callback: StreamCallback): void {
        parts.push(chunk.toString());
        callback();
      },
    });
    sink.on("finish", (): void => {
      console.log("2 piped " + parts.join("").length + " paused-first=" + paused + " " + parts.join("").slice(0, 10));
      server.close();
      next();
    });
    const paused = socket.isPaused();
    socket.pipe(sink);
  });
  server.listen(0, (): void => {
    const client = net.connect((server.address() as AddressInfo).port, (): void => {
      let text = "";
      for (let index = 0; index < 2000; index++) text = text + "0123456789";
      client.end(text);
    });
  });
}

function step3(next: () => void): void {
  // allowHalfOpen: the server keeps writing after the client's FIN.
  const server = net.createServer({ allowHalfOpen: true }, (socket: Socket): void => {
    socket.setEncoding("utf8");
    let got = "";
    socket.on("data", (data: string): void => {
      got = got + data;
    });
    socket.on("end", (): void => {
      socket.end("reply to " + got + " (writable " + socket.writable + ")");
    });
  });
  server.listen(0, (): void => {
    const client = net.connect((server.address() as AddressInfo).port);
    client.setEncoding("utf8");
    let reply = "";
    client.on("data", (data: string): void => {
      reply = reply + data;
    });
    client.on("close", (): void => {
      console.log("3 " + reply);
      server.close();
      next();
    });
    client.end("ping");
  });
}

function step4(next: () => void): void {
  // Idle timeout fires once without activity; the socket stays open.
  const server = net.createServer((socket: Socket): void => {
    socket.setTimeout(30, (): void => {
      console.log("4 timeout destroyed=" + socket.destroyed + " timeout=" + socket.timeout);
      socket.destroy();
    });
    socket.on("close", (): void => {
      server.close();
      next();
    });
  });
  server.listen(0, (): void => {
    const client = net.connect((server.address() as AddressInfo).port);
    client.on("close", (): void => {});
  });
}

function step5(next: () => void): void {
  // Without allowHalfOpen a write after the other side ended is EPIPE.
  const server = net.createServer((socket: Socket): void => {
    socket.resume();
    socket.on("end", (): void => {
      process.nextTick((): void => {
        socket.write("late", (error?: Error | null): void => {
          console.log("5 write cb " + (error !== undefined && error !== null ? (error as Error & { code?: string }).code : "none"));
        });
      });
    });
    socket.on("error", (error: Error): void => {
      console.log("5 error " + (error as Error & { code?: string }).code + " " + error.message);
    });
    socket.on("close", (hadError: boolean): void => {
      console.log("5 close " + hadError);
      server.close();
      next();
    });
  });
  server.listen(0, (): void => {
    const client = net.connect((server.address() as AddressInfo).port, (): void => {
      client.end();
    });
    client.resume();
  });
}

function step6(next: () => void): void {
  // A refused connection, then destroy(error) on a connected socket.
  const probe = net.createServer();
  probe.listen(0, (): void => {
    const port = (probe.address() as AddressInfo).port;
    probe.close((): void => {
      const refused = net.connect(port, "127.0.0.1");
      refused.on("error", (error: Error): void => {
        const e = error as Error & { code?: string; syscall?: string; address?: string };
        console.log("6 error " + e.code + " " + e.syscall + " " + e.address + " " + (e.message === "connect ECONNREFUSED 127.0.0.1:" + port));
      });
      refused.on("close", (hadError: boolean): void => {
        console.log("6 close " + hadError);
        const server = net.createServer((socket: Socket): void => {
          socket.on("error", (error: Error): void => {
            console.log("6 srv error " + error.message);
          });
          socket.on("close", (hadError2: boolean): void => {
            console.log("6 srv close " + hadError2 + " destroyed=" + socket.destroyed);
            server.close();
            next();
          });
          socket.destroy(new Error("bye"));
        });
        server.listen(0, (): void => {
          net.connect((server.address() as AddressInfo).port).on("error", (): void => {}).resume();
        });
      });
    });
  });
}

step1((): void => {
  step2((): void => {
    step3((): void => {
      step4((): void => {
        step5((): void => {
          step6((): void => {
            console.log("NET_STREAM_DONE");
          });
        });
      });
    });
  });
});
