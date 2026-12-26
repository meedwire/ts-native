import { console } from "native:console";
import net from "native:net";

// connect() and listen() reject a port that is NaN, negative, > 65535 or fractional with ERR_SOCKET_BAD_PORT.
function tryConnect(port: number | string): string {
  try {
    net.connect({ port, family: 4 }).on("error", () => {});
    return "no throw";
  } catch (error) {
    return error instanceof RangeError ? error.name : "other";
  }
}
function tryListen(port: number | string): string {
  try {
    const server = net.createServer();
    // @ts-expect-error: a string port is outside the declared types, but Node accepts numeric strings
    server.listen({ port });
    server.close();
    return "no throw";
  } catch (error) {
    return error instanceof RangeError ? error.name : "other";
  }
}
for (const port of [NaN, Infinity, -1, 65536, 1.5, "", " ", "0x", "-0x1"]) {
  console.log("connect " + port + " " + tryConnect(port) + " listen " + tryListen(port));
}
// Node validatePort accepts numeric strings: decimal and 0x-hex, whitespace around.
for (const port of ["0", "0x0", " 0 "]) {
  console.log("listen \"" + port + "\" " + tryListen(port));
}
console.log("NET_PORT_VALIDATION_DONE");
