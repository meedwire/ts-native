import { console } from "native:console";
import dgram from "native:dgram";
import type { ErrnoException } from "native:net";
import { Buffer } from "native:buffer";
import "native:string";

// The errors of native:dgram, with Node's codes and messages: bad types and
// options, a send after close, a second bind, an address in use or not local,
// a bad port, a message of the wrong type, offsets out of bounds, an oversized
// datagram. Values that are invalid by type carry a ts-expect-error: they are the
// point. Checked against Node.

function report(label: string, error: ErrnoException, port: number): void {
  const message = port > 0 ? error.message.split(":" + port).join(":PORT") : error.message;
  console.log(label + " | " + error.name + " | " + error.code + " | " + message + " | syscall " + error.syscall +
    " | errno<0 " + (error.errno !== undefined && error.errno < 0));
}

function isCoded(error: unknown): error is ErrnoException {
  return error instanceof Error && "code" in error;
}

function attempt(label: string, action: () => void): void {
  try {
    action();
    console.log(label + " | no error");
  } catch (error) {
    if (isCoded(error)) report(label, error, 0);
    else console.log(label + " | not a system error");
  }
}

function syncCases(): void {
  attempt("bad type", (): void => {
    // @ts-expect-error: an invalid type is the point
    dgram.createSocket("udp5");
  });
  attempt("bad type in options", (): void => {
    // @ts-expect-error: an invalid type is the point
    dgram.createSocket({ type: "tcp" });
  });
  attempt("recvBufferSize negative", (): void => {
    dgram.createSocket({ type: "udp4", recvBufferSize: -1 });
  });
  attempt("sendBufferSize fraction", (): void => {
    dgram.createSocket({ type: "udp4", sendBufferSize: 1.5 });
  });
  const closed = dgram.createSocket("udp4");
  closed.close();
  attempt("send after close", (): void => {
    closed.send("x", 1, "127.0.0.1");
  });
  attempt("close twice", (): void => {
    closed.close();
  });
  attempt("address after close", (): void => {
    closed.address();
  });
  attempt("bind after close", (): void => {
    closed.bind(0);
  });
  const fresh = dgram.createSocket("udp4");
  attempt("address before bind", (): void => {
    fresh.address();
  });
  attempt("send port zero", (): void => {
    fresh.send("x", 0, "127.0.0.1");
  });
  attempt("send port too big", (): void => {
    fresh.send("x", 70000, "127.0.0.1");
  });
  attempt("send port text", (): void => {
    // @ts-expect-error: a port that is text is the point
    fresh.send("x", "abc", "127.0.0.1");
  });
  attempt("send message of a number", (): void => {
    // @ts-expect-error: a message that is a number is the point
    fresh.send(5, 1234, "127.0.0.1");
  });
  attempt("send offset out of bounds", (): void => {
    fresh.send(Buffer.from("abc"), 5, 1, 1234, "127.0.0.1");
  });
  attempt("send length out of bounds", (): void => {
    fresh.send(Buffer.from("abc"), 1, 5, 1234, "127.0.0.1");
  });
  attempt("set buffer size unbound", (): void => {
    fresh.setRecvBufferSize(4096);
  });
  attempt("buffer size negative", (): void => {
    fresh.setRecvBufferSize(-1);
  });
  fresh.close();
}

function bindTwice(next: () => void): void {
  const socket = dgram.createSocket("udp4");
  socket.bind(0, "127.0.0.1", (): void => {
    attempt("bind twice", (): void => {
      socket.bind(0);
    });
    socket.close((): void => {
      next();
    });
  });
}

function addressInUse(next: () => void): void {
  const first = dgram.createSocket("udp4");
  const second = dgram.createSocket("udp4");
  first.bind(0, "127.0.0.1", (): void => {
    const port = first.address().port;
    second.on("error", (error): void => {
      report("address in use", error, port);
      console.log("address in use port " + (error.port === port) + " address " + error.address);
      second.bind(0, "127.0.0.1", (): void => {
        console.log("second binds again after the error");
        second.close((): void => {
          first.close((): void => {
            next();
          });
        });
      });
    });
    second.bind(port, "127.0.0.1", (): void => {
      console.log("second bound the same port without reuseAddr");
    });
  });
}

function reuseAddress(next: () => void): void {
  const first = dgram.createSocket({ type: "udp4", reuseAddr: true });
  const second = dgram.createSocket({ type: "udp4", reuseAddr: true });
  first.bind(0, "127.0.0.1", (): void => {
    second.bind(first.address().port, "127.0.0.1", (): void => {
      console.log("reuseAddr both bound " + (second.address().port === first.address().port));
      second.close((): void => {
        first.close((): void => {
          next();
        });
      });
    });
  });
}

function notLocal(next: () => void): void {
  const socket = dgram.createSocket("udp4");
  socket.on("error", (error): void => {
    report("address not local", error, 0);
    socket.close((): void => {
      next();
    });
  });
  socket.bind(0, "203.0.113.7");
}

function tooBig(next: () => void): void {
  const sender = dgram.createSocket("udp4");
  const target = dgram.createSocket("udp4");
  target.bind(0, "127.0.0.1", (): void => {
    const port = target.address().port;
    sender.send(Buffer.alloc(70000), port, "127.0.0.1", (error): void => {
      if (error !== null) report("datagram too big", error, port);
      else console.log("datagram too big | no error");
      sender.close((): void => {
        target.close((): void => {
          next();
        });
      });
    });
  });
}

function sendToNobody(next: () => void): void {
  const socket = dgram.createSocket("udp4");
  socket.send("hello", 9, "127.0.0.1", (error, bytes): void => {
    console.log("send to a port nobody listens on " + (error === null) + " " + bytes);
    socket.close((): void => {
      next();
    });
  });
}

syncCases();
bindTwice((): void => {
  addressInUse((): void => {
    reuseAddress((): void => {
      notLocal((): void => {
        tooBig((): void => {
          sendToNobody((): void => {
            console.log("done");
          });
        });
      });
    });
  });
});
