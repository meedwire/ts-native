// The Host header of a request with createConnection and no agent carries the
// port even when it is 80 (there is no agent, so no default port), as in Node;
// with the global agent port 80 is left out; an IPv6 host is bracketed.
// Compared with Node.
import http from "native:http";
import net from "native:net";
import { console } from "native:console";
import type { RequestOptions } from "native:http";
import type { AddressInfo, NetConnectOpts, Socket } from "native:net";
import "native:string";

const seen: string[] = [];
const server = http.createServer((req, res): void => {
  seen.push(String(req.headers.host));
  res.end();
});
server.listen(0, "127.0.0.1", (): void => {
  const port = (server.address() as AddressInfo).port;
  const toServer = (options: RequestOptions): Socket => {
    return net.createConnection({ host: "127.0.0.1", port } as NetConnectOpts);
  };
  const cases: RequestOptions[] = [
    { host: "foo", createConnection: toServer },
    { host: "foo", port: 8080, createConnection: toServer },
    { host: "::1", createConnection: toServer },
    { host: "foo:1234", createConnection: toServer },
  ];
  let pending = cases.length + 1;
  const done = (): void => {
    pending -= 1;
    if (pending > 0) return;
    // The agent case's Host has the server's (random) port.
    console.log(seen.map((host: string): string => host === "127.0.0.1:" + port ? "127.0.0.1:<port>" : host).sort().join(" | "));
    server.close();
  };
  for (const options of cases) http.get(options, (res): void => { res.resume(); res.on("end", done); });
  http.get({ host: "127.0.0.1", port, headers: { "x-case": "agent" } }, (res): void => { res.resume(); res.on("end", done); });
});
