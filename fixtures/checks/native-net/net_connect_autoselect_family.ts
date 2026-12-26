// net.connect to 'localhost' goes through dns.lookup (all addresses) and tries
// them in turn, families alternated: with the server only on 127.0.0.1, ::1 is
// refused ('connectionAttemptFailed') and 127.0.0.1 connects; on a port nobody
// listens, every attempt fails and the error is an AggregateError (code of the
// first). Also autoSelectFamily: false (one address) and a family. Compared with Node.
import net from "native:net";
import type { AddressInfo, Socket } from "native:net";
import type { Buffer } from "native:buffer";
import { console } from "native:console";
import "native:string";

const lines: string[] = [];

function finish(): void {
  let index = 0;
  while (index < lines.length) {
    console.log(lines[index]!);
    index += 1;
  }
}

function attempts(label: string, socket: Socket): void {
  socket.on("lookup", (error: Error | null, address: string, family: number | string, host: string): void => {
    lines.push(label + " lookup " + (error === null ? "ok" : error.message) + " " + address + " " + family + " " + host);
  });
  socket.on("connectionAttempt", (address: string, port: number, family: number): void => {
    lines.push(label + " attempt " + address + " family=" + family + " port=" + (port > 0));
  });
  socket.on("connectionAttemptFailed", (address: string, port: number, family: number, error: Error): void => {
    lines.push(label + " failed " + address + " family=" + family + " code=" + (error as Error & { code?: string }).code);
  });
}

const server = net.createServer((socket: Socket): void => {
  socket.end("hi");
});

server.listen(0, "127.0.0.1", (): void => {
  const port = (server.address() as AddressInfo).port;
  const client = net.connect({ port, host: "localhost" });
  attempts("ok", client);
  client.on("connect", (): void => {
    lines.push("ok connect remote=" + client.remoteAddress + " family=" + client.remoteFamily +
      " attempted=" + (client.autoSelectFamilyAttemptedAddresses ?? []).length);
  });
  client.on("data", (chunk: Buffer): void => {
    lines.push("ok data " + chunk.toString());
  });
  client.on("close", (): void => {
    server.close((): void => {
      const closed = net.connect({ port, host: "localhost" });
      attempts("closed", closed);
      closed.on("error", (error: Error): void => {
        const aggregate = error as Error & { code?: string; errors?: Error[] };
        lines.push("closed error " + error.name + " aggregate=" + (error instanceof AggregateError) + " code=" + aggregate.code +
          " errors=" + (aggregate.errors ?? []).length + " message=[" + error.message + "]");
      });
      closed.on("close", (): void => {
        const single = net.connect({ port, host: "localhost", family: 4 });
        attempts("family4", single);
        single.on("error", (error: Error): void => {
          lines.push("family4 error " + (error as Error & { code?: string }).code + " " + error.message.replace(String(port), "PORT"));
        });
        single.on("close", (): void => {
          const off = net.connect({ port, host: "localhost", autoSelectFamily: false });
          attempts("off", off);
          off.on("error", (error: Error): void => {
            lines.push("off error " + (error as Error & { code?: string }).code + " " + error.message.replace(String(port), "PORT"));
          });
          off.on("close", finish);
        });
      });
    });
  });
});
