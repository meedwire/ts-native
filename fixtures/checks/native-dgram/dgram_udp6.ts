import { console } from "native:console";
import dgram from "native:dgram";
import type { RemoteInfo, Socket } from "native:dgram";
import { Buffer } from "native:buffer";
import "native:string";

// udp6 on the loopback: bind to ::1, a datagram there and back, the family of
// the address and of rinfo, and the default bind of a udp6 socket ("::"). A
// system without IPv6 on loopback reports EADDRNOTAVAIL or EAFNOSUPPORT the
// same way in Node and here. Checked against Node.

const server: Socket = dgram.createSocket("udp6");
const client: Socket = dgram.createSocket("udp6");
const wide: Socket = dgram.createSocket("udp6");

server.on("error", (error): void => {
  console.log("server error " + error.code + " " + error.syscall);
  wide.close();
  client.close();
});

server.on("message", (msg: Buffer, rinfo: RemoteInfo): void => {
  console.log("server message " + msg.toString() + " from " + rinfo.address + " " + rinfo.family + " " + rinfo.size);
  server.send(msg.toString().toUpperCase(), rinfo.port, rinfo.address);
});

client.on("message", (msg: Buffer, rinfo: RemoteInfo): void => {
  console.log("client message " + msg.toString() + " from " + rinfo.address + " " + rinfo.family);
  client.close();
  server.close((): void => {
    console.log("server close");
  });
});

wide.bind(0, (): void => {
  const address = wide.address();
  console.log("wide " + address.address + " " + address.family + " " + (address.port > 0));
  wide.close();
});

server.bind(0, "::1", (): void => {
  const address = server.address();
  console.log("server listening " + address.address + " " + address.family + " " + (address.port > 0));
  client.send("ping6", address.port, "::1");
});
