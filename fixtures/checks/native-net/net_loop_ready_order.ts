// Ready descriptors are served in the order they became ready, as in Node
// (libuv waits on kqueue/epoll): a FIN sent before another socket's data is seen
// first. poll(2) served them by watcher slot, and B (the older watcher) won.
// A is reading before the FIN goes out, so only the dispatch order decides.
// Compared with Node.
import net from "native:net";
import { console } from "native:console";
import type { AddressInfo, Socket } from "native:net";
import "native:string";

const accepted: Socket[] = [];
const seen: string[] = [];
let clientB: Socket | null = null;

function record(event: string): void {
  seen.push(event);
  if (seen.length < 2) return;
  console.log("first: " + seen[0]);
  console.log("then: " + seen[1]);
  clientB!.end();
  server.close();
}

const server = net.createServer((s: Socket) => {
  accepted.push(s);
  s.resume();
  if (accepted.length < 2) return;
  // accepted[0] is B, accepted[1] is A. Once A is reading (its "ready" came in),
  // A's FIN goes out first, then B's data.
  const serverB = accepted[0]!;
  const serverA = accepted[1]!;
  serverA.once("data", () => {
    serverA.on("finish", () => { serverB.write("data"); });
    serverA.end();
  });
});

server.listen(0, () => {
  const port = (server.address() as AddressInfo).port;
  const b = net.createConnection(port);
  clientB = b;
  b.on("data", () => { record("B data"); });
  b.on("connect", () => {
    const a = net.createConnection(port);
    a.on("end", () => { record("A end"); });
    a.on("connect", () => { a.write("ready"); });
    a.resume();
  });
});
