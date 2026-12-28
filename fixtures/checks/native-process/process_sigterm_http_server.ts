import { createServer, get } from "native:http";
import process from "native:process";
import { console } from "native:console";
import { setTimeout } from "native:timers";

// The stop of a service: SIGTERM arrives with a request half answered. The server takes no new connection, the answer goes out whole, and the program
// ends by itself, with code 0.
let port = 0;
let closed = false;
let body = "";

const server = createServer((_request, response) => {
  response.write("first half, ");
  setTimeout(() => response.end("second half"), 300);
});

process.on("SIGTERM", (signal) => {
  console.log("stopping:", signal);
  server.close(() => {
    closed = true;
  });
  const refused = get({ host: "127.0.0.1", port, path: "/late" }, () => console.log("late: answered"));
  refused.on("error", () => console.log("late: refused"));
});
process.on("exit", (code) => {
  console.log("closed:", closed);
  console.log("body:", body);
  console.log("exit", code);
});

server.listen(0, "127.0.0.1", () => {
  const address = server.address();
  if (address === null || typeof address === "string") return;
  port = address.port;
  get({ host: "127.0.0.1", port, path: "/slow", agent: false }, (response) => {
    response.setEncoding("utf8");
    response.on("data", (chunk: string) => {
      if (body === "") process.kill(process.pid, "SIGTERM");
      body += chunk;
    });
  });
});
