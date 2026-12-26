// IPv6 as in Node: listen(port) without a host is "::" dual-stack (IPv6
// family), "::1" and other IPv6 literals connect over IPv6, an IPv4 client of a
// dual-stack server shows as ::ffff:a.b.c.d, and listen on 127.0.0.1 or ::1
// stays on that family. Compared with Node.
import net from "native:net";
import type { AddressInfo, Socket } from "native:net";
import { console } from "native:console";

// The server's and the client's callbacks race; the lines print in a fixed order at the end of each case.
function serve(host: string | undefined, label: string, connectTo: string, next: () => void): void {
  let serverLine = "";
  let clientLine = "";
  const server = net.createServer((socket: Socket): void => {
    serverLine = label + " server sees " + socket.remoteAddress + " " + socket.remoteFamily + " local " + socket.localAddress + " " + socket.localFamily;
    socket.end("hi");
  });
  const onListening = (): void => {
    const address = server.address() as AddressInfo;
    console.log(label + " listening " + address.address + " " + address.family + " " + (address.port > 0));
    const client = net.connect({ host: connectTo, port: address.port }, (): void => {
      clientLine = label + " client " + client.remoteAddress + " " + client.remoteFamily + " " + (client.remotePort === address.port);
    });
    client.setEncoding("utf8");
    let received = "";
    client.on("data", (data: string): void => {
      received += data;
    });
    client.on("close", (): void => {
      console.log(serverLine);
      console.log(clientLine);
      console.log(label + " got " + received);
      server.close(next);
    });
  };
  if (host === undefined) server.listen(0, onListening);
  else server.listen(0, host, onListening);
}

serve(undefined, "any/v6", "::1", (): void => {
  serve(undefined, "any/v4", "127.0.0.1", (): void => {
    serve("127.0.0.1", "v4-only", "127.0.0.1", (): void => {
      serve("::1", "v6-loopback", "::1", (): void => {
        console.log("isIPv6 " + net.isIPv6("::ffff:127.0.0.1") + " " + net.isIP("fe80::1"));
      });
    });
  });
});
