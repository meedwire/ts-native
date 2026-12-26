// TLSSocket and Server APIs over a connection (agent1): exportKeyingMaterial
// (same bytes on both ends, its context, its argument errors and before the
// handshake), renegotiate on TLS 1.3 (OpenSSL's 'wrong ssl version'),
// getCertificate on each end, and the 48-byte session ticket keys. Compared
// with Node.
import tls from "native:tls";
import type { TLSSocket } from "native:tls";
import type { AddressInfo } from "native:net";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import "native:string";
import { agent1Cert, agent1Key } from "./tls_keys.ts";

const lines: string[] = [];

function code(run: () => void): string {
  try {
    run();
    return "no error";
  } catch (error) {
    if (error instanceof Error) return error.name + " " + (error as Error & { code?: string }).code + " " + error.message.split("\n")[0];
    return "thrown";
  }
}

const server = tls.createServer({ key: agent1Key, cert: agent1Cert }, (socket: TLSSocket): void => {
  const material = socket.exportKeyingMaterial(32, "EXPORTER-test").toString("hex");
  const withContext = socket.exportKeyingMaterial(32, "EXPORTER-test", Buffer.from([1, 2])).toString("hex");
  socket.write(material + " " + withContext);
  const cert = socket.getCertificate() as { subject?: { CN?: string } };
  lines.push("server certificate CN=" + (cert.subject ?? {}).CN);
  socket.end();
});

server.listen(0, "127.0.0.1", (): void => {
  const port = (server.address() as AddressInfo).port;
  const keys = server.getTicketKeys();
  lines.push("ticket keys " + keys.length);
  lines.push("set short " + code((): void => { server.setTicketKeys(Buffer.alloc(10)); }));
  // @ts-expect-error: not a buffer on purpose
  lines.push("set string " + code((): void => { server.setTicketKeys("x"); }));
  server.setTicketKeys(Buffer.alloc(48, 7));
  lines.push("set ok " + server.getTicketKeys().length);
  const socket = tls.connect({ port, host: "127.0.0.1", rejectUnauthorized: false }, (): void => {
    const mine = socket.exportKeyingMaterial(32, "EXPORTER-test").toString("hex");
    const mineContext = socket.exportKeyingMaterial(32, "EXPORTER-test", Buffer.from([1, 2])).toString("hex");
    let received = "";
    socket.on("data", (chunk: Buffer): void => {
      received += chunk.toString();
    });
    socket.on("end", (): void => {
      const parts = received.split(" ");
      lines.push("same material " + (parts[0] === mine) + " same with context " + (parts[1] === mineContext) + " differ " + (mine !== mineContext));
      lines.push("lengths " + socket.exportKeyingMaterial(1, "a").length + " " + socket.exportKeyingMaterial(200, "b", Buffer.alloc(0)).length);
      lines.push("length 0 " + code((): void => { socket.exportKeyingMaterial(0, "a"); }));
      // @ts-expect-error: a label that is not a string on purpose
      lines.push("label null " + code((): void => { socket.exportKeyingMaterial(8, null); }));
      // @ts-expect-error: a context that is not a buffer on purpose
      lines.push("context string " + code((): void => { socket.exportKeyingMaterial(8, "a", "x"); }));
      const cert = socket.getCertificate();
      lines.push("client certificate keys " + (cert === null ? "null" : Object.keys(cert).length));
      const result = socket.renegotiate({}, (error: Error | null): void => {
        const failure = error as (Error & { code?: string; library?: string; reason?: string }) | null;
        lines.push("renegotiate " + (failure === null ? "ok" : failure.code + " " + failure.message + " " + failure.library + " " + failure.reason));
        socket.end();
        server.close((): void => {
          let index = 0;
          while (index < lines.length) {
            console.log(lines[index]!);
            index += 1;
          }
        });
      });
      lines.push("renegotiate returned " + result);
    });
  });
  lines.push("before secure " + code((): void => { socket.exportKeyingMaterial(8, "a"); }));
});
