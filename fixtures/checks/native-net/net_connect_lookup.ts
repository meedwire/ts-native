// net.connect with options.lookup (Node's lookupAndConnect): the function gets
// the host and { family, hints, all }, 'lookup' is emitted per address and the
// address it gives is connected; an IP host skips it; its error destroys the
// socket. Compared with Node.
import net from "native:net";
import type { LookupFunction, Socket } from "native:net";
import { console } from "native:console";
import { format } from "native:util";

const lines: string[] = [];
const server = net.createServer((socket: Socket): void => {
  socket.end("hi");
});

function attempt(label: string, port: number, host: string, lookup: LookupFunction, next: () => void): void {
  const socket = net.connect({ port, host, lookup });
  socket.on("lookup", (error: unknown, address: unknown, family: unknown, name: unknown): void => {
    lines.push(label + " lookup " + (error === null ? "null" : "error") + " " + format("%j %j %j", address, family, name));
  });
  socket.on("connect", (): void => { lines.push(label + " connect " + socket.remoteAddress); });
  socket.on("error", (error: Error): void => { lines.push(label + " error " + error.message); });
  socket.on("close", (): void => { next(); });
  socket.resume();
}

server.listen(0, "127.0.0.1", (): void => {
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  attempt("all", port, "example.invalid", (host: string, options: { family?: number; hints?: number; all?: boolean }, callback: (error: Error | null, address?: string | { address: string; family: number }[], family?: number) => void): void => {
    lines.push("all asked " + host + " " + format("%j", options));
    callback(null, [{ address: "127.0.0.1", family: 4 }]);
  }, (): void => {
    attempt("ip", port, "127.0.0.1", (): void => { lines.push("ip asked (unexpected)"); }, (): void => {
      attempt("failing", port, "example.invalid", (_host: string, _options: { family?: number; hints?: number; all?: boolean }, callback: (error: Error | null, address?: string | { address: string; family: number }[], family?: number) => void): void => {
        callback(new Error("no such host"));
      }, (): void => {
        server.close();
        let index = 0;
        while (index < lines.length) {
          console.log(lines[index]!);
          index += 1;
        }
      });
    });
  });
});
