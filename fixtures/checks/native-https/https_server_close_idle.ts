// native:https: three nested GETs on keep-alive sockets of the global agent,
// each from the previous response's callback (bodies left unread), then
// server.close(), which closes the idle connections. Node reports no error:
// the TLS transport stays half-open so close_notify still goes out after the
// server's FIN (KNOWN_ISSUES §163). Compared with Node.
import https from "native:https";
import type { IncomingMessage, ServerResponse } from "native:http";
import { console } from "native:console";
import { agent1Cert, agent1Key } from "../native-tls/tls_keys.ts";

const server = https.createServer({ key: agent1Key, cert: agent1Cert }, (req: IncomingMessage, res: ServerResponse): void => {
  console.log("S " + req.url);
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.write("hello\n");
  res.end();
});
server.listen(0, "127.0.0.1", (): void => {
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  const u = "https://127.0.0.1:" + port + "/foo?bar";
  const r1 = https.get(u, { rejectUnauthorized: false }, (): void => {
    console.log("C1 response");
    const r2 = https.get(u, { rejectUnauthorized: false }, (): void => {
      console.log("C2 response");
      const r3 = https.get(u, { rejectUnauthorized: false }, (): void => {
        console.log("C3 response");
        server.close();
      });
      r3.on("error", (e: Error): void => { console.log("C3 error " + e.message); });
    });
    r2.on("error", (e: Error): void => { console.log("C2 error " + e.message); });
  });
  r1.on("error", (e: Error): void => { console.log("C1 error " + e.message); });
});
