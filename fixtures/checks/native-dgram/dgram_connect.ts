import { console } from "native:console";
import dgram from "native:dgram";
import type { RemoteInfo, Socket } from "native:dgram";
import type { ErrnoException } from "native:net";
import { Buffer } from "native:buffer";
import "native:string";

// connect, send on a connected socket, remoteAddress, disconnect, bind with an
// options object, and unref: the server is unref'd and never closed, so the
// program ends when the client closes. Checked against Node.

const server: Socket = dgram.createSocket({ type: "udp4" }, (msg: Buffer, rinfo: RemoteInfo): void => {
  console.log("server message " + msg.toString() + " from " + rinfo.address);
  server.send("pong:" + msg.toString(), rinfo.port, rinfo.address);
});
const client: Socket = dgram.createSocket("udp4");

function isCoded(error: unknown): error is ErrnoException {
  return error instanceof Error && "code" in error;
}

function attempt(label: string, action: () => void): void {
  try {
    action();
    console.log(label + " ok");
  } catch (error) {
    if (isCoded(error)) console.log(label + " " + error.code + " " + error.message);
    else console.log(label + " not a system error");
  }
}

client.on("message", (msg: Buffer): void => {
  console.log("client message " + msg.toString());
  client.disconnect();
  attempt("remoteAddress after disconnect", (): void => {
    client.remoteAddress();
  });
  client.close((): void => {
    console.log("client close");
  });
});

server.bind({ port: 0, address: "127.0.0.1" }, (): void => {
  server.unref();
  console.log("server listening " + server.address().address);
  attempt("remoteAddress before connect", (): void => {
    client.remoteAddress();
  });
  attempt("disconnect before connect", (): void => {
    client.disconnect();
  });
  client.connect(server.address().port, "127.0.0.1", (): void => {
    const remote = client.remoteAddress();
    console.log("client connected " + remote.address + " " + remote.family + " " + (remote.port === server.address().port));
    attempt("connect twice", (): void => {
      client.connect(1, "127.0.0.1");
    });
    attempt("send with destination while connected", (): void => {
      client.send("x", 1, "127.0.0.1");
    });
    client.send("ping", (error, bytes): void => {
      console.log("client sent " + bytes + " error " + (error !== null));
    });
  });
});
