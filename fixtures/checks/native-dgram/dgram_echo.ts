import { console } from "native:console";
import dgram from "native:dgram";
import type { RemoteInfo, Socket } from "native:dgram";
import { Buffer } from "native:buffer";
import "native:string";

// native:dgram over real UDP on loopback, in Node's event order: a server echoes
// every datagram to its sender; the client (bound by its first send) sends three,
// one after the other: a text, a datagram of no bytes, and one of 1400 bytes to
// "localhost" (a name, resolved by dns.lookup). Checked against Node.

const server: Socket = dgram.createSocket("udp4");
const client: Socket = dgram.createSocket("udp4");

const big = Buffer.alloc(1400);
for (let index = 0; index < big.length; index++) big[index] = index % 251;
const payloads: Buffer[] = [Buffer.from("hello"), Buffer.alloc(0), big];
const names: string[] = ["text", "empty", "big"];
const targets: string[] = ["127.0.0.1", "127.0.0.1", "localhost"];
let received = 0;

function sum(buffer: Buffer): number {
  let total = 0;
  for (let index = 0; index < buffer.length; index++) total += buffer[index]!;
  return total;
}

function sendNext(): void {
  const payload = payloads[received]!;
  client.send(payload, server.address().port, targets[received]!, (error, bytes): void => {
    console.log("client sent " + names[received] + " " + bytes + " error " + (error !== null));
  });
}

server.on("listening", (): void => {
  const address = server.address();
  console.log("server listening " + address.address + " " + address.family + " " + (address.port > 0));
  sendNext();
});

server.on("message", (msg: Buffer, rinfo: RemoteInfo): void => {
  console.log("server message " + msg.length + " sum " + sum(msg) + " from " + rinfo.address + " " + rinfo.family + " size " + rinfo.size + " " + (rinfo.port > 0));
  server.send(msg, rinfo.port, rinfo.address, (error, bytes): void => {
    console.log("server sent " + bytes + " error " + (error !== null));
  });
});

client.on("listening", (): void => {
  const address = client.address();
  console.log("client listening " + address.address + " " + address.family + " " + (address.port > 0));
});

client.on("message", (msg: Buffer, rinfo: RemoteInfo): void => {
  console.log("client echo " + names[received] + " " + msg.length + " sum " + sum(msg) + " size " + rinfo.size + " from " + rinfo.address);
  received += 1;
  if (received < payloads.length) {
    sendNext();
    return;
  }
  client.close((): void => {
    console.log("client close");
    server.close((): void => {
      console.log("server close");
    });
  });
});

server.bind(0, "127.0.0.1");
