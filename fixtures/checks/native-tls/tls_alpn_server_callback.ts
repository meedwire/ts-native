// native:tls server `ALPNCallback({ servername, protocols })`: the callback picks the protocol (it replaces
// ALPNProtocols); `undefined` rejects with the no_application_protocol alert; a value the client did not offer is
// ERR_TLS_ALPN_CALLBACK_INVALID_RESULT; ALPNCallback together with ALPNProtocols throws. Compared with Node.
import tls from "native:tls";
import type { TLSSocket } from "native:tls";
import type { AddressInfo } from "native:net";
import { console } from "native:console";
import "native:string";
import { agent1Cert, agent1Key, ca1Cert } from "./tls_keys.ts";

const lines: string[] = [];
const codeOf = (error: Error): string => String((error as Error & { code?: string }).code);

const attempt = (label: string, callback: (arg: { servername: string; protocols: string[] }) => string | undefined,
  offer: string[], done: () => void): void => {
  const server = tls.createServer({
    key: agent1Key,
    cert: agent1Cert,
    ALPNCallback: (arg: { servername: string; protocols: string[] }): string | undefined => {
      lines.push(label + " callback servername=" + arg.servername + " protocols=" + arg.protocols.join(","));
      return callback(arg);
    },
  }, (socket: TLSSocket): void => {
    lines.push(label + " server alpn=" + String(socket.alpnProtocol));
    socket.end();
  });
  server.on("tlsClientError", (error: Error, socket: TLSSocket): void => {
    lines.push(label + " tlsClientError " + codeOf(error));
    socket.destroy();
  });
  server.listen(0, "127.0.0.1", (): void => {
    const port = (server.address() as AddressInfo).port;
    const client = tls.connect({ port, host: "127.0.0.1", servername: "agent1", ca: [ca1Cert], ALPNProtocols: offer }, (): void => {
      lines.push(label + " client alpn=" + String(client.alpnProtocol));
      client.end();
    });
    client.on("error", (error: Error): void => {
      lines.push(label + " client error " + (codeOf(error) === "ECONNRESET" ? "ECONNRESET" : codeOf(error)));
    });
    client.on("close", (): void => { server.close((): void => { done(); }); });
  });
};

const flush = (): void => {
  let at = 0;
  while (at < lines.length) {
    console.log(lines[at]!);
    at += 1;
  }
};

attempt("second", (arg): string | undefined => arg.protocols[1], ["a", "b", "c"], (): void => {
  attempt("reject", (arg): string | undefined => arg.protocols[1], ["a"], (): void => {
    attempt("invalid", (): string | undefined => "http/5", ["http/1", "h2"], (): void => {
      try {
        tls.createServer({ ALPNCallback: (): string | undefined => "a", ALPNProtocols: ["b", "c"] });
        lines.push("both: no throw");
      } catch (error) {
        lines.push("both: " + (error instanceof Error ? codeOf(error) : "not an error"));
      }
      flush();
    });
  });
});
