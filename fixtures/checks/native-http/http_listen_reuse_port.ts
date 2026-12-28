// Two servers of native:http on one port: with `reusePort` both listen, and the port still answers when one of them
// closes; if one of the two does not ask for it, EADDRINUSE. The lines were not taken from Node: on macOS, where this was
// proven, libuv refuses the option (ENOTSUP).
import { console } from "native:console";
import http from "native:http";
import type { ListenOptions, Server } from "native:http";

function open(name: string, options: ListenOptions, then: (server: Server, port: number) => void): void {
  const server = http.createServer((_request, response) => response.end("from " + name));
  server.on("error", (error) => {
    console.log(name, "code" in error ? error.code : error.message);
    then(server, 0);
  });
  server.listen({ host: "127.0.0.1", ...options }, () => {
    const address = server.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;
    console.log(name, "listening", options.port === 0 || options.port === port);
    then(server, port);
  });
}

function ask(port: number, then: (text: string) => void): void {
  http.get({ host: "127.0.0.1", port, agent: false }, (response) => {
    let text = "";
    response.on("data", (chunk) => { text += String(chunk); });
    response.on("end", () => then(text));
  });
}

open("first", { port: 0, reusePort: true }, (first, port) => {
  open("second", { port, reusePort: true }, (second) => {
    open("without", { port }, () => {
      first.close(() => {
        ask(port, (text) => {
          console.log(text);
          second.close(() => {
            open("alone", { port: 0 }, (alone, own) => {
              open("late", { port: own, reusePort: true }, () => {
                alone.close(() => console.log("HTTP_LISTEN_REUSE_PORT_DONE"));
              });
            });
          });
        });
      });
    });
  });
});
