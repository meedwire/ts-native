// A client request's uniqueHeaders joins a repeated header's values with "; "
// on one line (setHeader + appendHeader too); Agent's maxTotalSockets is
// validated as Node does (a TypeError naming the received value, a RangeError
// for -1, 0 and NaN). Compared with Node.
import { console } from "native:console";
import http from "native:http";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import "native:string";

function show(run: () => void): void {
  try {
    run();
    console.log("no error");
  } catch (error) {
    const named = error instanceof RangeError ? "RangeError" : error instanceof TypeError ? "TypeError" : "Error";
    console.log(named + " " + (error instanceof Error ? error.message : ""));
  }
}
// @ts-expect-error: a non-number maxTotalSockets (the check of the error)
show(() => new http.Agent({ maxTotalSockets: "test" }));
// @ts-expect-error: a long string, cut in the message
show(() => new http.Agent({ maxTotalSockets: "a value long enough to be cut short" }));
show(() => new http.Agent({ maxTotalSockets: -1 }));
show(() => new http.Agent({ maxTotalSockets: NaN }));
show(() => new http.Agent({ maxTotalSockets: Infinity }));

const server = http.createServer((req: IncomingMessage, res: ServerResponse): void => {
  console.log("raw " + req.rawHeaders.filter((value: string, index: number): boolean => index % 2 === 0 || !value.startsWith("127.0.0.1:")).join("|"));
  res.end("ok");
});
server.listen(0, "127.0.0.1", (): void => {
  const req = http.request({
    host: "127.0.0.1",
    port: (server.address() as AddressInfo).port,
    method: "POST",
    headers: { "connection": "close", "X-Joined": ["a", "b"], "X-Split": ["c", "d"] },
    uniqueHeaders: ["x-joined", "X-Later"],
  }, (res: IncomingMessage): void => {
    res.resume();
    res.on("end", (): void => {
      server.close();
      console.log("UNIQUE_HEADERS_DONE");
    });
  });
  req.setHeader("X-Later", ["e", "f"]);
  req.appendHeader("x-later", "g");
  req.end();
});
